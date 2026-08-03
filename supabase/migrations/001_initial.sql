-- Beleidsmonitor initial schema
-- Run in Supabase SQL editor or via supabase db push
--
-- ISOLATION NOTICE: this Supabase project is SHARED with other internal tools.
-- Every table/function/trigger owned by this app is prefixed with `bm_` in the
-- `public` schema (a dedicated schema would require changing the project-wide
-- PostgREST "exposed schemas" setting, which risks affecting other tools that
-- share this project). Keep using the `bm_` prefix for any future migration.

create extension if not exists "pgcrypto";

-- Profiles (1:1 with auth.users)
create table if not exists public.bm_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  organisation text,
  email text,
  created_at timestamptz not null default now()
);

alter table public.bm_profiles enable row level security;

drop policy if exists "bm_profiles_select_own" on public.bm_profiles;
create policy "bm_profiles_select_own"
  on public.bm_profiles for select
  using (auth.uid() = id);

drop policy if exists "bm_profiles_update_own" on public.bm_profiles;
create policy "bm_profiles_update_own"
  on public.bm_profiles for update
  using (auth.uid() = id);

drop policy if exists "bm_profiles_insert_own" on public.bm_profiles;
create policy "bm_profiles_insert_own"
  on public.bm_profiles for insert
  with check (auth.uid() = id);

-- Auto-create a profile row whenever a new auth user signs up.
create or replace function public.bm_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.bm_profiles (id, full_name, organisation, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'organisation',
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists bm_on_auth_user_created on auth.users;
create trigger bm_on_auth_user_created
  after insert on auth.users
  for each row execute function public.bm_handle_new_user();

-- Documents (shared catalog; readable by authenticated users, writable by the
-- app's own sync jobs which act as an authenticated user).
create table if not exists public.bm_documents (
  id uuid primary key default gen_random_uuid(),
  external_id text not null,
  source text not null,
  title text not null,
  document_type text not null,
  published_at timestamptz not null,
  modified_at timestamptz not null,
  organisation text not null,
  author text,
  summary text not null default '',
  body_text text not null default '',
  source_url text not null,
  political_party text,
  politician text,
  committee text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source, external_id)
);

create index if not exists bm_documents_published_at_idx on public.bm_documents (published_at desc);
create index if not exists bm_documents_document_type_idx on public.bm_documents (document_type);
create index if not exists bm_documents_organisation_idx on public.bm_documents (organisation);

alter table public.bm_documents
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('dutch', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('dutch', coalesce(summary, '')), 'B') ||
    setweight(to_tsvector('dutch', coalesce(body_text, '')), 'C')
  ) stored;

create index if not exists bm_documents_search_vector_idx
  on public.bm_documents using gin (search_vector);

alter table public.bm_documents enable row level security;

drop policy if exists "bm_documents_select_authenticated" on public.bm_documents;
create policy "bm_documents_select_authenticated"
  on public.bm_documents for select
  to authenticated
  using (true);

drop policy if exists "bm_documents_write_authenticated" on public.bm_documents;
create policy "bm_documents_write_authenticated"
  on public.bm_documents for insert
  to authenticated
  with check (true);

drop policy if exists "bm_documents_update_authenticated" on public.bm_documents;
create policy "bm_documents_update_authenticated"
  on public.bm_documents for update
  to authenticated
  using (true)
  with check (true);

-- Document topics
create table if not exists public.bm_document_topics (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.bm_documents(id) on delete cascade,
  topic text not null,
  unique (document_id, topic)
);

alter table public.bm_document_topics enable row level security;

drop policy if exists "bm_document_topics_select_authenticated" on public.bm_document_topics;
create policy "bm_document_topics_select_authenticated"
  on public.bm_document_topics for select
  to authenticated
  using (true);

drop policy if exists "bm_document_topics_write_authenticated" on public.bm_document_topics;
create policy "bm_document_topics_write_authenticated"
  on public.bm_document_topics for all
  to authenticated
  using (true)
  with check (true);

-- Per-user read/hidden state for shared catalog documents
create table if not exists public.bm_document_state (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.bm_documents(id) on delete cascade,
  is_read boolean not null default false,
  is_hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, document_id)
);

alter table public.bm_document_state enable row level security;

drop policy if exists "bm_document_state_manage_own" on public.bm_document_state;
create policy "bm_document_state_manage_own"
  on public.bm_document_state for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Monitors
create table if not exists public.bm_monitors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  query text not null,
  minimum_context_score integer not null default 40 check (minimum_context_score between 0 and 100),
  notification_frequency text not null default 'daily',
  notification_channel text not null default 'email',
  notification_email text,
  is_active boolean not null default true,
  last_checked_at timestamptz,
  new_match_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bm_monitors_user_id_idx on public.bm_monitors (user_id);

alter table public.bm_monitors enable row level security;

drop policy if exists "bm_monitors_manage_own" on public.bm_monitors;
create policy "bm_monitors_manage_own"
  on public.bm_monitors for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Monitor filters
create table if not exists public.bm_monitor_filters (
  id uuid primary key default gen_random_uuid(),
  monitor_id uuid not null references public.bm_monitors(id) on delete cascade,
  filter_type text not null,
  filter_value text not null
);

alter table public.bm_monitor_filters enable row level security;

drop policy if exists "bm_monitor_filters_manage_own" on public.bm_monitor_filters;
create policy "bm_monitor_filters_manage_own"
  on public.bm_monitor_filters for all
  using (
    exists (
      select 1 from public.bm_monitors m
      where m.id = monitor_id and m.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.bm_monitors m
      where m.id = monitor_id and m.user_id = auth.uid()
    )
  );

-- Monitor matches
create table if not exists public.bm_monitor_matches (
  id uuid primary key default gen_random_uuid(),
  monitor_id uuid not null references public.bm_monitors(id) on delete cascade,
  document_id uuid not null references public.bm_documents(id) on delete cascade,
  context_score integer not null check (context_score between 0 and 100),
  matched_terms text[] not null default '{}',
  explanation text not null default '',
  is_new boolean not null default true,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (monitor_id, document_id)
);

alter table public.bm_monitor_matches enable row level security;

drop policy if exists "bm_monitor_matches_manage_own" on public.bm_monitor_matches;
create policy "bm_monitor_matches_manage_own"
  on public.bm_monitor_matches for all
  using (
    exists (
      select 1 from public.bm_monitors m
      where m.id = monitor_id and m.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.bm_monitors m
      where m.id = monitor_id and m.user_id = auth.uid()
    )
  );

-- Lists
create table if not exists public.bm_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

alter table public.bm_lists enable row level security;

drop policy if exists "bm_lists_manage_own" on public.bm_lists;
create policy "bm_lists_manage_own"
  on public.bm_lists for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- List documents
create table if not exists public.bm_list_documents (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.bm_lists(id) on delete cascade,
  document_id uuid not null references public.bm_documents(id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  unique (list_id, document_id)
);

alter table public.bm_list_documents enable row level security;

drop policy if exists "bm_list_documents_manage_own" on public.bm_list_documents;
create policy "bm_list_documents_manage_own"
  on public.bm_list_documents for all
  using (
    exists (
      select 1 from public.bm_lists l
      where l.id = list_id and l.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.bm_lists l
      where l.id = list_id and l.user_id = auth.uid()
    )
  );

-- Notifications
create table if not exists public.bm_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid references public.bm_monitors(id) on delete set null,
  type text not null,
  title text not null default '',
  message text not null default '',
  status text not null default 'unread',
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.bm_notifications enable row level security;

drop policy if exists "bm_notifications_manage_own" on public.bm_notifications;
create policy "bm_notifications_manage_own"
  on public.bm_notifications for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- User feedback
create table if not exists public.bm_user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.bm_documents(id) on delete cascade,
  monitor_id uuid references public.bm_monitors(id) on delete set null,
  feedback_type text not null,
  comment text,
  created_at timestamptz not null default now()
);

alter table public.bm_user_feedback enable row level security;

drop policy if exists "bm_user_feedback_manage_own" on public.bm_user_feedback;
create policy "bm_user_feedback_manage_own"
  on public.bm_user_feedback for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Full-text search helper (websearch syntax: "phrase", OR, -exclude)
create or replace function public.bm_search_documents(
  search_query text,
  min_score float default 0.0
)
returns table (
  id uuid,
  title text,
  document_type text,
  published_at timestamptz,
  organisation text,
  summary text,
  source_url text,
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
    ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) as rank
  from public.bm_documents d
  where d.search_vector @@ websearch_to_tsquery('dutch', search_query)
    and ts_rank(d.search_vector, websearch_to_tsquery('dutch', search_query)) >= min_score
  order by rank desc, d.published_at desc;
$$;
