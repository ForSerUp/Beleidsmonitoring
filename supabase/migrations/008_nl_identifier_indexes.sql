-- FASE C / B: NL identifier cross-walk lookup index
-- Renumbered from 007 → 008 so Track A FTS overload fix stays 007 (PGRST203).
-- Safe alongside Track A migrations (IF NOT EXISTS). Does not alter FTS/outbox.

create index if not exists bm_document_identifiers_lookup_idx
  on public.bm_document_identifiers (id_type, id_value);

create index if not exists bm_document_identifiers_version_idx
  on public.bm_document_identifiers (document_version_id);
