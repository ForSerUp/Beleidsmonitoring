-- Beleidsmonitor archive pipeline (registry, jobs, raw capture, versions, outbox)
-- Run after 001_initial.sql and 002_eu_persistence.sql.
--
-- ISOLATION: only bm_-prefixed objects on the shared public schema.

-- ---------------------------------------------------------------------------
-- Source registry
-- ---------------------------------------------------------------------------

create table if not exists public.bm_sources (
  id text primary key,
  name text not null,
  organisation text,
  monitoring_area text not null default 'NL',
  enabled boolean not null default true,
  approved_for_backfill boolean not null default false,
  adapter_kind text not null default 'legacy',
  endpoints jsonb not null default '[]'::jsonb,
  capabilities jsonb not null default '{}'::jsonb,
  coverage_contract jsonb not null default '{}'::jsonb,
  sync_config jsonb not null default '{}'::jsonb,
  known_limits text[] not null default '{}',
  licence_notes text,
  feature_flag text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bm_sources enable row level security;

drop policy if exists "bm_sources_select_authenticated" on public.bm_sources;
create policy "bm_sources_select_authenticated"
  on public.bm_sources for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Sync runs + checkpoints
-- ---------------------------------------------------------------------------

create table if not exists public.bm_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.bm_sources(id) on delete cascade,
  run_type text not null check (run_type in ('incremental', 'backfill', 'reconcile', 'extract')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'paused', 'completed', 'failed', 'cancelled')),
  stream_key text not null default 'default',
  date_from date,
  date_to date,
  page_budget int,
  rate_budget int,
  dry_run boolean not null default false,
  counters jsonb not null default '{}'::jsonb,
  error_class text,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bm_sync_runs_source_status_idx
  on public.bm_sync_runs (source_id, status, created_at desc);

alter table public.bm_sync_runs enable row level security;

drop policy if exists "bm_sync_runs_select_authenticated" on public.bm_sync_runs;
create policy "bm_sync_runs_select_authenticated"
  on public.bm_sync_runs for select
  to authenticated
  using (true);

create table if not exists public.bm_sync_checkpoints (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.bm_sources(id) on delete cascade,
  stream_key text not null default 'default',
  cursor_value text,
  watermark text,
  window_from date,
  window_to date,
  status text not null default 'active'
    check (status in ('active', 'paused', 'caught_up', 'failed')),
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (source_id, stream_key)
);

alter table public.bm_sync_checkpoints enable row level security;

drop policy if exists "bm_sync_checkpoints_select_authenticated" on public.bm_sync_checkpoints;
create policy "bm_sync_checkpoints_select_authenticated"
  on public.bm_sync_checkpoints for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Raw landing zone
-- ---------------------------------------------------------------------------

create table if not exists public.bm_raw_records (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.bm_sources(id) on delete cascade,
  external_id text not null,
  source_version text,
  raw_hash text not null,
  content_type text,
  payload jsonb,
  storage_uri text,
  http_status int,
  fetched_at timestamptz not null default now(),
  sync_run_id uuid references public.bm_sync_runs(id) on delete set null,
  is_tombstone boolean not null default false,
  unique (source_id, external_id, raw_hash)
);

create index if not exists bm_raw_records_source_external_idx
  on public.bm_raw_records (source_id, external_id);

alter table public.bm_raw_records enable row level security;

drop policy if exists "bm_raw_records_select_authenticated" on public.bm_raw_records;
create policy "bm_raw_records_select_authenticated"
  on public.bm_raw_records for select
  to authenticated
  using (true);

create table if not exists public.bm_raw_assets (
  id uuid primary key default gen_random_uuid(),
  raw_record_id uuid references public.bm_raw_records(id) on delete cascade,
  source_id text not null references public.bm_sources(id) on delete cascade,
  original_uri text not null,
  content_type text,
  content_length bigint,
  content_hash text,
  storage_uri text,
  fetch_status text not null default 'pending'
    check (fetch_status in ('pending', 'downloaded', 'failed', 'skipped')),
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'queued', 'done', 'failed', 'skipped')),
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bm_raw_assets_extraction_idx
  on public.bm_raw_assets (extraction_status, updated_at);

alter table public.bm_raw_assets enable row level security;

drop policy if exists "bm_raw_assets_select_authenticated" on public.bm_raw_assets;
create policy "bm_raw_assets_select_authenticated"
  on public.bm_raw_assets for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Versioned documents (archive truth; bm_documents stays UI projection)
-- ---------------------------------------------------------------------------

create table if not exists public.bm_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid,
  source_id text not null,
  external_id text not null,
  version_ordinal int not null default 1,
  title text not null,
  summary text not null default '',
  published_at timestamptz,
  modified_at timestamptz,
  source_url text,
  normalised jsonb not null default '{}'::jsonb,
  raw_record_id uuid references public.bm_raw_records(id) on delete set null,
  is_active boolean not null default true,
  is_tombstone boolean not null default false,
  created_at timestamptz not null default now(),
  unique (source_id, external_id, version_ordinal)
);

create index if not exists bm_document_versions_active_idx
  on public.bm_document_versions (source_id, external_id)
  where is_active = true;

alter table public.bm_document_versions enable row level security;

drop policy if exists "bm_document_versions_select_authenticated" on public.bm_document_versions;
create policy "bm_document_versions_select_authenticated"
  on public.bm_document_versions for select
  to authenticated
  using (true);

create table if not exists public.bm_document_identifiers (
  id uuid primary key default gen_random_uuid(),
  document_version_id uuid not null references public.bm_document_versions(id) on delete cascade,
  id_type text not null,
  id_value text not null,
  unique (id_type, id_value, document_version_id)
);

create table if not exists public.bm_document_relations (
  id uuid primary key default gen_random_uuid(),
  from_version_id uuid not null references public.bm_document_versions(id) on delete cascade,
  to_version_id uuid references public.bm_document_versions(id) on delete set null,
  relation_type text not null,
  target_ref text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.bm_document_provenance (
  id uuid primary key default gen_random_uuid(),
  document_version_id uuid not null references public.bm_document_versions(id) on delete cascade,
  source_id text not null,
  request_url text,
  fetched_at timestamptz,
  normalizer_version text,
  rights_note text,
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.bm_document_texts (
  id uuid primary key default gen_random_uuid(),
  document_version_id uuid not null references public.bm_document_versions(id) on delete cascade,
  extractor_version text not null,
  language text default 'nl',
  full_text text not null default '',
  char_count int not null default 0,
  page_count int,
  quality text not null default 'unknown',
  ocr_used boolean not null default false,
  content_hash text,
  extracted_at timestamptz not null default now(),
  failure_reason text,
  unique (document_version_id, extractor_version)
);

create index if not exists bm_document_texts_version_idx
  on public.bm_document_texts (document_version_id);

alter table public.bm_document_texts enable row level security;

drop policy if exists "bm_document_texts_select_authenticated" on public.bm_document_texts;
create policy "bm_document_texts_select_authenticated"
  on public.bm_document_texts for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Transactional outbox (index / extract work)
-- ---------------------------------------------------------------------------

create table if not exists public.bm_outbox_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null
    check (event_type in ('extract_text', 'index_fts', 'index_semantic', 'download_asset', 'reconcile')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'done', 'failed', 'dead')),
  attempts int not null default 0,
  available_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bm_outbox_events_poll_idx
  on public.bm_outbox_events (status, available_at)
  where status in ('pending', 'processing');

alter table public.bm_outbox_events enable row level security;

drop policy if exists "bm_outbox_events_select_authenticated" on public.bm_outbox_events;
create policy "bm_outbox_events_select_authenticated"
  on public.bm_outbox_events for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Archive-aware FTS helper (extends existing bm_search_documents)
-- Filters + keyset pagination for server search API.
-- ---------------------------------------------------------------------------

create or replace function public.bm_search_documents_archive(
  search_query text,
  min_score float default 0.0,
  filter_source text default null,
  filter_area text default null,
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
    d.source_url,
    d.source,
    d.monitoring_area,
    ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) as rank
  from public.bm_documents d
  where d.search_vector @@ websearch_to_tsquery('dutch', search_query)
    and ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) >= min_score
    and (filter_source is null or d.source = filter_source)
    and (filter_area is null or d.monitoring_area = filter_area)
  order by rank desc, d.published_at desc
  limit greatest(1, least(result_limit, 200))
  offset greatest(0, result_offset);
$$;

-- ---------------------------------------------------------------------------
-- Seed registry rows (idempotent)
-- ---------------------------------------------------------------------------

insert into public.bm_sources (
  id, name, organisation, monitoring_area, enabled, approved_for_backfill,
  adapter_kind, endpoints, capabilities, coverage_contract, sync_config, known_limits, licence_notes, feature_flag
) values
  (
    'tweede_kamer',
    'Tweede Kamer Open Data',
    'Tweede Kamer der Staten-Generaal',
    'NL', true, false, 'syncfeed',
    '["https://gegevensmagazijn.tweedekamer.nl/OData/v5","https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0/Feed"]'::jsonb,
    '{"pagination":"skiptoken","fullText":"resource","incremental":true}'::jsonb,
    '{"collection":"Document SyncFeed","historyStart":"2008-01-01","incrementalBootstrapDays":365,"accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"workerPageBudget":20,"extractPreviewCap":25,"coverageStart":null}'::jsonb,
    array['HTTP sync max 20 SyncFeed pages','preview extract 25 docs / 15MiB / 25 PDF pages / 20k chars','file cursor legacy .data/tk-syncfeed.json'],
    'Open data; fair use / soft IP limits',
    'SOURCE_TWEEDE_KAMER_BACKFILL_ENABLED'
  ),
  (
    'officiele_bekendmakingen',
    'Officiële bekendmakingen (KOOP OEP)',
    'KOOP / Logius',
    'NL', true, false, 'sru',
    '["https://repository.overheid.nl/sru"]'::jsonb,
    '{"pagination":"startRecord","fullText":"manifest","incremental":true,"upstreamTotal":true}'::jsonb,
    '{"collection":"c.product-area==officielepublicaties","historyStart":"broad","defaultIncrementalFrom":"2025-01-01","accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2025-01-01"}'::jsonb,
    array['Interactive sync max ~1000 records/run','metadata-only in product path','hidden default date 2025-01-01 until config override'],
    'Fair use; official publications',
    'SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_ENABLED'
  ),
  (
    'eerste_kamer',
    'Eerste Kamer via KOOP',
    'Eerste Kamer / KOOP',
    'NL', true, false, 'sru',
    '["https://repository.overheid.nl/sru"]'::jsonb,
    '{"pagination":"startRecord","fullText":"manifest","incremental":true}'::jsonb,
    '{"collection":"officielepublicaties + Eerste Kamer phrase","defaultIncrementalFrom":"2025-01-01","accessClass":"public","note":"derived via KOOP"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2025-01-01"}'::jsonb,
    array['Derived KOOP filter; no independent EK open API'],
    'Via KOOP SRU',
    null
  ),
  (
    'rijksoverheid',
    'Rijksoverheid-publicaties via KOOP',
    'KOOP / Logius',
    'NL', true, false, 'sru',
    '["https://repository.overheid.nl/sru"]'::jsonb,
    '{"pagination":"startRecord","fullText":"metadata","incremental":true}'::jsonb,
    '{"collection":"ministerial OEP filter","defaultIncrementalFrom":"2025-07-01","accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2025-07-01"}'::jsonb,
    array['Creator/text filter may be incomplete'],
    'Via KOOP SRU',
    null
  ),
  (
    'bwb',
    'Wetten.nl / BWB',
    'KOOP / Logius',
    'NL', true, false, 'sru',
    '["https://zoekservice.overheid.nl/sru/Search"]'::jsonb,
    '{"pagination":"startRecord","fullText":"toestand-xml-url","incremental":true,"upstreamTotal":true}'::jsonb,
    '{"collection":"x-connection=BWB","defaultIncrementalFrom":"2026-01-01","accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2026-01-01"}'::jsonb,
    array['Default date 2026-01-01 in incremental mode','toestand XML stored as URL only'],
    'Fair use',
    'SOURCE_BWB_BACKFILL_ENABLED'
  ),
  (
    'internetconsultatie',
    'Internetconsultatie',
    'Overheid.nl',
    'NL', true, false, 'rest',
    '["https://www.internetconsultatie.nl/rest/openconsultaties/"]'::jsonb,
    '{"pagination":"none","fullText":"metadata","incremental":false}'::jsonb,
    '{"collection":"open consultaties only","historyStart":null,"accessClass":"public","note":"not a full historical archive"}'::jsonb,
    '{"interactiveMaxPages":1}'::jsonb,
    array['Open list only; no historical pagination'],
    'Public open consultations',
    null
  ),
  (
    'wetgevingskalender',
    'Wetgevingskalender',
    'KOOP / Logius',
    'NL', true, false, 'sru',
    '["https://zoekservice.overheid.nl/sru/Search?x-connection=wgk","https://zoekservice.overheid.nl/sru/Search?x-connection=eur"]'::jsonb,
    '{"pagination":"startRecord","fullText":"metadata","incremental":true,"upstreamTotal":true}'::jsonb,
    '{"collection":"wgk + eur","defaultIncrementalFrom":"2024-01-01","accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2024-01-01","connections":["wgk","eur"]}'::jsonb,
    array['New adapter; metadata-focused'],
    'KOOP SRU public',
    'SOURCE_WETGEVINGSKALENDER_ENABLED'
  ),
  (
    'cvdr',
    'CVDR lokale regelingen',
    'KOOP / Logius',
    'NL', true, false, 'sru',
    '["https://zoekservice.overheid.nl/sru/Search?x-connection=cvdr"]'::jsonb,
    '{"pagination":"startRecord","fullText":"xml","incremental":true,"upstreamTotal":true}'::jsonb,
    '{"collection":"x-connection=cvdr","defaultIncrementalFrom":"2024-01-01","accessClass":"public"}'::jsonb,
    '{"interactiveMaxPages":10,"pageSize":100,"coverageStart":"2024-01-01"}'::jsonb,
    array['Schema verify in staging before backfill'],
    'KOOP SRU public',
    'SOURCE_CVDR_ENABLED'
  ),
  (
    'open_raadsinformatie',
    'Open Raadsinformatie',
    'VNG / deelnemende overheden',
    'NL', false, false, 'elastic',
    '["https://api.openraadsinformatie.nl/v1/elastic/"]'::jsonb,
    '{"pagination":"from/size","fullText":"origin-links","incremental":false}'::jsonb,
    '{"collection":"participating municipalities only","accessClass":"public","note":"coverage ≠ nationwide; legal approval required"}'::jsonb,
    '{"interactiveMaxPages":5,"pageSize":50}'::jsonb,
    array['Not all municipalities','licence/coverage must be validated','disabled until SOURCE_ORI_ENABLED'],
    'Validate licence before production; feature-flagged',
    'SOURCE_ORI_ENABLED'
  )
on conflict (id) do update set
  name = excluded.name,
  organisation = excluded.organisation,
  endpoints = excluded.endpoints,
  capabilities = excluded.capabilities,
  coverage_contract = excluded.coverage_contract,
  sync_config = excluded.sync_config,
  known_limits = excluded.known_limits,
  licence_notes = excluded.licence_notes,
  feature_flag = excluded.feature_flag,
  updated_at = now();
