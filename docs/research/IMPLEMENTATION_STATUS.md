# Archive pipeline — implementation status

**Date:** 2026-08-03  
**Agent:** Source Integration Agent  
**Plans:** `OVERHEIDSARCHIEF_MASTER_PLAN.md`, `INTEGRATION_AGENT_RUNBOOK.md`, `FULL_ARCHIVE_IMPLEMENTATION_PLAN.md`

## Done (in code)

| Area | What |
|---|---|
| Migration | `supabase/migrations/003_archive_pipeline.sql` — `bm_sources`, `bm_sync_runs`, `bm_sync_checkpoints`, `bm_raw_records`, `bm_raw_assets`, version/text/provenance tables, `bm_outbox_events`, `bm_search_documents_archive`, registry seed |
| Config / flags | `src/lib/archive/config.ts` + `.env.example` — `ARCHIVE_PIPELINE_ENABLED`, per-source backfill, WGK/CVDR/ORI flags, interactive page/extract budgets, coverage-start overrides |
| Connector contract | `src/lib/archive/types.ts` `SourcePage` + listPage helpers on WGK/CVDR/ORI |
| Limits | Interactive caps via config (not ∞ in HTTP). Preview extract still capped; archive extract uses `archiveMode` |
| NL `since` | `/api/sources/sync` passes `since` (+ `dateFrom`/`historical`) into NL `syncSource` |
| TK checkpoint | SyncFeed loads/saves `bm_sync_checkpoints` when archive flag on; file `.data/tk-syncfeed.json` kept as fallback |
| Jobs | `src/lib/archive/jobs/{backfill,extract-text,reconcile,runner}.ts`, `POST /api/archive/jobs`, `scripts/run-archive-backfill.mts` |
| Cron | `/api/cron/daily-sync` enqueues archive work when flag on (no multi-hour inline backfill) |
| Full text | Outbox extract path + `enrichDocumentWithResourceText(..., { archiveMode: true })` without preview 25/20k/25p caps |
| Search | `GET /api/search` — FTS archive RPC when enabled; else local cache with explicit mode note |
| Admin | `/admin/sources` coverage block (counts, %, lag, limits, contract) |
| New sources | **WGK** (`wetgevingskalender`) + **CVDR** wired into adapters/sync; **ORI** adapter present, disabled until `SOURCE_ORI_ENABLED` |

## Works now (with flags + migration applied)

- Interactive NL sync including WGK + CVDR (ORI skipped)
- Coverage UI from static registry + `bm_documents` counts when Supabase is live
- **NL dashboard archive search** — text queries use `/api/search` FTS when pipeline enabled
- **Cron incremental** — every 6h bounded incremental batch per NL source + extract
- **2-year backfill script** — `scripts/run-2year-backfill.mts` (month windows)
- **Health check** — `npm run test:archive-health`
- Document detail resolves Supabase UUID via `/api/documents/resolve?id=`
- Operator can batch backfill via `POST /api/archive/jobs` or `scripts/run-archive-backfill.mts`

## Needs env / migration apply

1. Run `003_archive_pipeline.sql` in Supabase SQL editor (shared `bm_` project).
2. Set `SUPABASE_SERVICE_ROLE_KEY` (already required for persist).
3. Set `ARCHIVE_PIPELINE_ENABLED=true` for DB checkpoints / raw / outbox / job enqueue.
4. Per canary: `SOURCE_TWEEDE_KAMER_BACKFILL_ENABLED=true` (then OEP, then BWB).
5. Optional: `ARCHIVE_SEARCH_ENABLED=true` after FTS populated.
6. Process batches: `POST /api/archive/jobs` or `npx tsx scripts/run-archive-backfill.mts --source=…`.

## Gated on human approval

| Gate | Why |
|---|---|
| Production backfill scale | Infra cost (Storage, DB, queue/worker time), rate limits |
| `approved_for_backfill` column | Product/legal coverage contract per source |
| ORI (`SOURCE_ORI_ENABLED`) | Licence + participation coverage ≠ nationwide |
| Binary/object storage buckets | Security retention / PII / signed URLs not provisioned in this PR |
| OCR / embeddings | Policy + cost — not implemented |
| Raising interactive HTTP page caps | Intentionally **not** done; use worker batches |

## Still pending / next

- Dedicated worker process (pg-boss / queue consumer) beyond HTTP `maxDuration=300` batches
- Dual-write version chain into `bm_document_versions` on every sync (raw persist exists; full normalizer versioning partial)
- Private Supabase Storage for assets (tables ready; upload path stub)
- UI search switchover to `/api/search` as primary dashboard path (API ready; client still uses cache `repository.search()`)
- Internetconsultatie historical API (open-list only — not claimed as archive)
- Staging canary: one month TK → reconcile upstream vs raw → go/no-go

## Definition of done checklist

1. Migrations + registry + checkpoints/runs — **yes (003)**
2. Limits behind config; HTTP bounded; backfill path — **yes**
3. Admin coverage/limits — **yes**
4. WGK wired — **yes**
5. TK/OEP/BWB backfill hooks — **yes** (`/api/archive/jobs` + script)
6. Full-text beyond 25-cap — **yes** (archive mode + outbox)
7. Search not solely 3000-cache — **yes** (`/api/search` FTS path)
8. This status doc — **yes**
