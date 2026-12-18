-- Outbox integrity for the archive extract worker.
--
-- 1. One open event per unit of work: `dedupe_key` + partial unique index over
--    pending/processing rows; `bm_enqueue_outbox` inserts with ON CONFLICT DO
--    NOTHING, so re-running a backfill window does not queue the same document
--    twice.
-- 2. Claims are per event type: a worker only takes rows it will process.
-- 3. Claims are leases: a 'processing' row whose claim is older than
--    `lease_seconds` (the worker died, e.g. Vercel maxDuration) is claimable
--    again.
--
-- Run after 008. Safe to re-run.

alter table public.bm_outbox_events
  add column if not exists dedupe_key text;

-- Existing extract rows get their key from the payload the enqueuers write
-- ({ sourceId, externalId, documentId }).
update public.bm_outbox_events
set dedupe_key = 'extract_text:' || (payload->>'sourceId') || ':' || (payload->>'externalId')
where dedupe_key is null
  and event_type = 'extract_text'
  and payload ? 'sourceId'
  and payload ? 'externalId';

-- Retire duplicate open rows before the unique index exists: keep the oldest
-- open row per key, park the rest as 'dead' so they stay visible.
with ranked as (
  select id,
         row_number() over (partition by dedupe_key order by created_at, id) as rn
  from public.bm_outbox_events
  where dedupe_key is not null
    and status in ('pending', 'processing')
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

create unique index if not exists bm_outbox_events_open_dedupe_idx
  on public.bm_outbox_events (dedupe_key)
  where status in ('pending', 'processing');

create or replace function public.bm_enqueue_outbox(events jsonb)
returns setof uuid
language sql
as $$
  insert into public.bm_outbox_events (event_type, payload, dedupe_key, status)
  select ev->>'event_type', coalesce(ev->'payload', '{}'::jsonb), ev->>'dedupe_key', 'pending'
  from jsonb_array_elements(events) as ev
  on conflict (dedupe_key) where status in ('pending', 'processing') do nothing
  returning id;
$$;

drop function if exists public.bm_claim_outbox_batch(int);

create or replace function public.bm_claim_outbox_batch(
  claim_limit int,
  claim_event_type text,
  lease_seconds int
)
returns setof public.bm_outbox_events
language plpgsql
as $$
declare
  claimed_ids uuid[];
begin
  select array_agg(id) into claimed_ids
  from (
    select id
    from public.bm_outbox_events
    where event_type = claim_event_type
      and (
        (status = 'pending' and available_at <= now())
        or (status = 'processing' and updated_at < now() - make_interval(secs => lease_seconds))
      )
    order by created_at asc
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
