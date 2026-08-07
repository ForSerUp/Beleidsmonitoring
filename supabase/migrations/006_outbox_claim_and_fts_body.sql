-- Safe parallel outbox claims + body_text in archive FTS results.

create or replace function public.bm_claim_outbox_batch(claim_limit int default 25)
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
    where status = 'pending'
      and available_at <= now()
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

-- Return type changed (added body_text) — CREATE OR REPLACE is not enough.
drop function if exists public.bm_search_documents_archive(
  text,
  double precision,
  text,
  text,
  timestamp with time zone,
  timestamp with time zone,
  text[],
  integer,
  integer
);

create or replace function public.bm_search_documents_archive(
  search_query text,
  min_score float default 0.0,
  filter_source text default null,
  filter_area text default null,
  filter_date_from timestamptz default null,
  filter_date_to timestamptz default null,
  filter_organisations text[] default null,
  result_limit int default 50,
  result_offset int default 0
)
returns table (
  id uuid,
  title text,
  document_type text,
  published_at timestamptz,
  organisation text,
  summary text,
  body_text text,
  source_url text,
  source text,
  monitoring_area text,
  rank real
)
language sql
stable
as $$
  select
    d.id,
    d.title,
    d.document_type,
    d.published_at,
    d.organisation,
    d.summary,
    left(coalesce(d.body_text, ''), 2000) as body_text,
    d.source_url,
    d.source,
    d.monitoring_area,
    ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) as rank
  from public.bm_documents d
  where d.search_vector @@ websearch_to_tsquery('dutch', search_query)
    and ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) >= min_score
    and (filter_source is null or d.source = filter_source)
    and (filter_area is null or d.monitoring_area = filter_area)
    and (filter_date_from is null or d.published_at >= filter_date_from)
    and (filter_date_to is null or d.published_at <= filter_date_to)
    and (
      filter_organisations is null
      or cardinality(filter_organisations) = 0
      or d.organisation = any(filter_organisations)
    )
  order by rank desc, d.published_at desc
  limit greatest(1, least(result_limit, 200))
  offset greatest(0, result_offset);
$$;
