-- Beleidsmonitor EU persistence
-- Run in Supabase SQL editor after 001_initial.sql.
--
-- ISOLATION: only bm_-prefixed objects on the shared public schema.

-- ---------------------------------------------------------------------------
-- Extend bm_documents with monitoring area + EU first-class fields
-- ---------------------------------------------------------------------------

alter table public.bm_documents
  add column if not exists monitoring_area text not null default 'NL';

alter table public.bm_documents
  add column if not exists title_nl text,
  add column if not exists title_en text,
  add column if not exists procedure_id text,
  add column if not exists com_number text,
  add column if not exists celex_number text,
  add column if not exists swd_number text,
  add column if not exists cellar_uuid text,
  add column if not exists ep_document_number text,
  add column if not exists council_document_number text,
  add column if not exists act_id text,
  add column if not exists dossier_id text,
  add column if not exists legislative_stage text,
  add column if not exists procedure_type text,
  add column if not exists access_status text,
  add column if not exists eu_status text,
  add column if not exists rapporteur text,
  add column if not exists political_group text,
  add column if not exists vote_type text,
  add column if not exists consultation_deadline date;

create index if not exists bm_documents_monitoring_area_idx
  on public.bm_documents (monitoring_area);

create index if not exists bm_documents_procedure_id_idx
  on public.bm_documents (procedure_id)
  where procedure_id is not null;

create index if not exists bm_documents_celex_number_idx
  on public.bm_documents (celex_number)
  where celex_number is not null;

create index if not exists bm_documents_dossier_id_idx
  on public.bm_documents (dossier_id)
  where dossier_id is not null;

-- ---------------------------------------------------------------------------
-- EU legislative dossiers
-- ---------------------------------------------------------------------------

create table if not exists public.bm_eu_dossiers (
  id uuid primary key default gen_random_uuid(),
  -- Stable upsert key: procedure:<id> | com:<n> | celex:<n> | client:<id>
  external_key text not null unique,
  title text not null,
  title_nl text,
  title_en text,
  summary text not null default '',
  status text not null default 'aangekondigd',
  current_stage text not null default 'aankondiging',
  latest_development text not null default '',
  latest_development_date timestamptz not null default now(),
  procedure_id text not null default 'onbekend',
  procedure_type text not null default 'ordinary_legislative',
  com_number text,
  celex_number text,
  institutions text[] not null default '{}',
  responsible_committee text,
  rapporteur text,
  rapporteur_group text,
  policy_areas text[] not null default '{}',
  next_deadline date,
  next_deadline_label text,
  linked_document_ids text[] not null default '{}',
  linked_vote_document_ids text[] not null default '{}',
  linked_delegated_act_ids text[] not null default '{}',
  linked_implementing_act_ids text[] not null default '{}',
  official_source_urls text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bm_eu_dossiers_procedure_id_idx
  on public.bm_eu_dossiers (procedure_id);

create index if not exists bm_eu_dossiers_updated_at_idx
  on public.bm_eu_dossiers (updated_at desc);

alter table public.bm_eu_dossiers enable row level security;

drop policy if exists "bm_eu_dossiers_select_authenticated" on public.bm_eu_dossiers;
create policy "bm_eu_dossiers_select_authenticated"
  on public.bm_eu_dossiers for select
  to authenticated
  using (true);

drop policy if exists "bm_eu_dossiers_insert_authenticated" on public.bm_eu_dossiers;
create policy "bm_eu_dossiers_insert_authenticated"
  on public.bm_eu_dossiers for insert
  to authenticated
  with check (true);

drop policy if exists "bm_eu_dossiers_update_authenticated" on public.bm_eu_dossiers;
create policy "bm_eu_dossiers_update_authenticated"
  on public.bm_eu_dossiers for update
  to authenticated
  using (true)
  with check (true);

-- ---------------------------------------------------------------------------
-- Dossier identifiers
-- ---------------------------------------------------------------------------

create table if not exists public.bm_eu_dossier_identifiers (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.bm_eu_dossiers(id) on delete cascade,
  type text not null,
  value text not null,
  unique (dossier_id, type, value)
);

create index if not exists bm_eu_dossier_identifiers_value_idx
  on public.bm_eu_dossier_identifiers (type, value);

alter table public.bm_eu_dossier_identifiers enable row level security;

drop policy if exists "bm_eu_dossier_identifiers_select_authenticated"
  on public.bm_eu_dossier_identifiers;
create policy "bm_eu_dossier_identifiers_select_authenticated"
  on public.bm_eu_dossier_identifiers for select
  to authenticated
  using (true);

drop policy if exists "bm_eu_dossier_identifiers_write_authenticated"
  on public.bm_eu_dossier_identifiers;
create policy "bm_eu_dossier_identifiers_write_authenticated"
  on public.bm_eu_dossier_identifiers for all
  to authenticated
  using (true)
  with check (true);

-- ---------------------------------------------------------------------------
-- Dossier timeline events
-- ---------------------------------------------------------------------------

create table if not exists public.bm_eu_dossier_timeline_events (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.bm_eu_dossiers(id) on delete cascade,
  event_date timestamptz not null,
  event_type text not null,
  description text not null default '',
  institution text,
  document_id uuid references public.bm_documents(id) on delete set null,
  official_source_url text,
  source_url text not null default '',
  ai_enhanced boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists bm_eu_dossier_timeline_events_dossier_date_idx
  on public.bm_eu_dossier_timeline_events (dossier_id, event_date desc);

alter table public.bm_eu_dossier_timeline_events enable row level security;

drop policy if exists "bm_eu_dossier_timeline_select_authenticated"
  on public.bm_eu_dossier_timeline_events;
create policy "bm_eu_dossier_timeline_select_authenticated"
  on public.bm_eu_dossier_timeline_events for select
  to authenticated
  using (true);

drop policy if exists "bm_eu_dossier_timeline_write_authenticated"
  on public.bm_eu_dossier_timeline_events;
create policy "bm_eu_dossier_timeline_write_authenticated"
  on public.bm_eu_dossier_timeline_events for all
  to authenticated
  using (true)
  with check (true);
