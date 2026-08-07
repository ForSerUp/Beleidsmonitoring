-- True FTS hit counts + approve priority sources for 2-year backfill.

create or replace function public.bm_search_documents_archive_count(
  search_query text,
  min_score float default 0.0,
  filter_source text default null,
  filter_area text default null,
  filter_date_from timestamptz default null,
  filter_date_to timestamptz default null,
  filter_organisations text[] default null
)
returns bigint
language sql
stable
as $$
  select count(*)::bigint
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
    );
$$;

update public.bm_sources
set approved_for_backfill = true
where id in ('tweede_kamer', 'officiele_bekendmakingen', 'bwb');
