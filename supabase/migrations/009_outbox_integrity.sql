-- Outbox integrity for the archive extract worker.
--
-- 1. One pending event per document: `dedupe_key` + partial unique index over
--    pending rows; `bm_enqueue_outbox` inserts with ON CONFLICT DO NOTHING.
--    A document re-fetched while its event is processing gets a new pending
--    event, because the fetch may have overwritten the extracted text.
-- 2. Claims are per event type: a worker only takes rows it will process.
-- 3. Claims are leases: a 'processing' row whose claim is older than
--    `lease_seconds` (its worker died) is claimable again.
-- 4. An attempt is counted when work on a row starts
--    (`bm_start_outbox_attempt`), so a document that kills its worker every
--    time ends 'dead' after `max_attempts` instead of cycling forever.
-- 5. `bm_complete_outbox` / `bm_release_outbox` only move rows still in
--    'processing'.
--
-- Run after 008 and before deploying code that calls these functions.
-- Safe to re-run.

drop index if exists public.bm_outbox_events_open_dedupe_idx;
drop index if exists public.bm_outbox_events_pending_dedupe_idx;

alter table public.bm_outbox_events
  add column if not exists dedupe_key text;

-- Extract rows get their key from the payload the enqueuers write
-- ({ sourceId, externalId, documentId }).
update public.bm_outbox_events
set dedupe_key = 'extract_text:' || (payload->>'sourceId') || ':' || (payload->>'externalId')
where dedupe_key is null
  and event_type = 'extract_text'
  and payload ? 'sourceId'
  and payload ? 'externalId';

-- Retire duplicate pending rows: keep the newest pending row per key (fresh
-- attempts, no backoff), park the rest as 'dead' so they stay visible.
with ranked as (
  select id,
         row_number() over (partition by dedupe_key order by created_at desc, id desc) as rn
  from public.bm_outbox_events
  where dedupe_key is not null
    and status = 'pending'
)
update public.bm_outbox_events e
set status = 'dead',
    last_error = 'duplicaat: opgeruimd door 009_outbox_integrity',
    updated_at = now()
from ranked
where e.id = ranked.id
  and ranked.rn > 1;

-- No code consumes non-extract events. Open ones would sit in the queue
-- forever; park them as 'dead' with a reason.
update public.bm_outbox_events
set status = 'dead',
    last_error = 'geen consumer voor dit event_type: opgeruimd door 009_outbox_integrity',
    updated_at = now()
where event_type <> 'extract_text'
  and status in ('pending', 'processing');

create unique index bm_outbox_events_pending_dedupe_idx
  on public.bm_outbox_events (dedupe_key)
  where status = 'pending';

create or replace function public.bm_enqueue_outbox(events jsonb)
returns setof uuid
language sql
as $$
  insert into public.bm_outbox_events (event_type, payload, dedupe_key, status)
  select ev->>'event_type', coalesce(ev->'payload', '{}'::jsonb), ev->>'dedupe_key', 'pending'
  from jsonb_array_elements(events) as ev
  on conflict (dedupe_key) where status = 'pending' do nothing
  returning id;
$$;

drop function if exists public.bm_claim_outbox_batch(int);
drop function if exists public.bm_claim_outbox_batch(int, text, int);

create or replace function public.bm_claim_outbox_batch(
  claim_limit int,
  claim_event_type text,
  lease_seconds int,
  max_attempts int
)
returns setof public.bm_outbox_events
language plpgsql
as $$
declare
  claimed_ids uuid[];
begin
  -- A stale claim that already used its last attempt killed its worker every
  -- time: park it instead of claiming it again.
  update public.bm_outbox_events
  set status = 'dead',
      last_error = coalesce(last_error, '') || ' | lease verlopen na laatste poging',
      updated_at = now()
  where event_type = claim_event_type
    and status = 'processing'
    and updated_at < now() - make_interval(secs => lease_seconds)
    and attempts >= max_attempts;

  select array_agg(id) into claimed_ids
  from (
    select id
    from public.bm_outbox_events
    where event_type = claim_event_type
      and (
        (status = 'pending' and available_at <= now())
        or (status = 'processing' and updated_at < now() - make_interval(secs => lease_seconds))
      )
    -- Fresh rows first: a reclaimed row that killed its worker must not
    -- block the rest of the queue at the head of every batch.
    order by attempts asc, created_at asc
    for update skip locked
    limit greatest(1, least(claim_limit, 200))
  ) sub;

  if claimed_ids is null then
    return;
  end if;

  update public.bm_outbox_events
  set status = 'processing', updated_at = now()
  where id = any(claimed_ids);

  return query
  select *
  from public.bm_outbox_events
  where id = any(claimed_ids);
end;
$$;

-- Count an attempt when work on a claimed row starts. Returns the new attempt
-- count, or null when the row is no longer 'processing' (finished, released).
-- A row another worker reclaimed after the lease is still 'processing': both
-- may then work on it, which repeats work but loses none.
create or replace function public.bm_start_outbox_attempt(event_id uuid)
returns int
language sql
as $$
  update public.bm_outbox_events
  set attempts = attempts + 1,
      last_error = 'poging gestart, niet afgerond',
      updated_at = now()
  where id = event_id
    and status = 'processing'
  returning attempts;
$$;

-- Finish a claimed row. ok: 'done'. Not ok: back to 'pending' with backoff, or
-- 'dead' once attempts reached max_attempts. If the document was enqueued
-- again meanwhile (a newer pending row holds the key), this row is retired.
create or replace function public.bm_complete_outbox(
  event_id uuid,
  ok boolean,
  error_message text,
  max_attempts int
)
returns void
language plpgsql
as $$
begin
  if ok then
    update public.bm_outbox_events
    set status = 'done', last_error = null, updated_at = now()
    where id = event_id and status = 'processing';
    return;
  end if;
  begin
    update public.bm_outbox_events
    set status = case when attempts >= max_attempts then 'dead' else 'pending' end,
        last_error = coalesce(error_message, 'unknown'),
        available_at = now() + make_interval(mins => least(60, power(2, attempts)::int)),
        updated_at = now()
    where id = event_id and status = 'processing';
  exception when unique_violation then
    update public.bm_outbox_events
    set status = 'dead',
        last_error = 'vervangen door nieuwer event | ' || coalesce(error_message, 'unknown'),
        updated_at = now()
    where id = event_id and status = 'processing';
  end;
end;
$$;

-- Hand back claimed rows the worker did not start (time budget reached),
-- without using an attempt.
create or replace function public.bm_release_outbox(event_ids uuid[])
returns void
language plpgsql
as $$
declare
  rid uuid;
begin
  foreach rid in array coalesce(event_ids, '{}') loop
    begin
      update public.bm_outbox_events
      set status = 'pending', updated_at = now()
      where id = rid and status = 'processing';
    exception when unique_violation then
      update public.bm_outbox_events
      set status = 'dead', last_error = 'vervangen door nieuwer event', updated_at = now()
      where id = rid and status = 'processing';
    end;
  end loop;
end;
$$;
