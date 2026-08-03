# Integration Agent Runbook — volledige NL-archiefpipeline

Dit runbook is uitvoerbaar in kleine, reviewbare wijzigingen. Start geen historische backfill of bulkdownload voordat de bron in het registry is gevalideerd en de approvals in `FULL_ARCHIVE_IMPLEMENTATION_PLAN.md` zijn afgevinkt.

## Doel en eerste volgorde

1. Tweede Kamer: duurzame SyncFeed cursor + metadatahistorie.
2. KOOP Officiële Publicaties: pagineerbare backfill met officiële totalen.
3. BWB: gewijzigde records plus toestand-XML als asset.

Gebruik Internetconsultatie pas daarna; de huidige adapter heeft uitsluitend de open-lijst en is daarom geen volledige historische bron.

## Stap 0 — Baseline vastleggen

- Noteer voor iedere bron de huidige `GET /api/sources/sync` status, adapter count, oudste/nieuwste datum, default datumfilter en HTTP/rate-limit gedrag.
- Leg in een registry record vast: `source_id`, collection/query, owner, licence/ToS, auth, formats, official total query, page/cursor contract, update/delete semantiek, historie-start, rate budget en approved status.
- Bevestig dat de volgende limieten een subset vormen, geen productdoel:
  - `MAX_PAGES_PER_SOURCE_SYNC = 10` — `src/lib/sources/adapters.ts:44`
  - `MAX_RESOURCE_ENRICH_PER_SYNC = 25` — `src/lib/sources/adapters.ts:40`
  - TK `MAX_PAGES_PER_SYNC = 20`, `BOOTSTRAP_LOOKBACK_DAYS = 365` — `src/lib/sources/tweede-kamer-syncfeed.ts:25-27`
  - TK preview extractie: 15 MB / 25 pagina's / 20.000 tekens — `src/lib/sources/tweede-kamer-resource.ts:5-9`
  - KOOP/BWB date defaults — `officiele-bekendmakingen.ts:169`, `bwb.ts:183`

## Stap 1 — Voeg persistente archive- en jobtabellen toe

**Nieuw bestand:** `supabase/migrations/003_archive_pipeline.sql` (nummer aanpassen als nodig).

Voeg minimaal toe:

- `bm_sources`: registry/config + `enabled`, `approved_for_backfill`, `capabilities`, `coverage_contract`.
- `bm_sync_runs`: run type (`incremental|backfill|reconcile`), source, status, counters, started/finished, error classification.
- `bm_sync_checkpoints`: unieke `(source_id, stream_key)`, cursor/watermark/window, status, `updated_at`.
- `bm_raw_records`: unieke source record/version/hash, raw JSON/XML storage reference, fetched metadata.
- `bm_raw_assets`: original URI, content type/length/hash, fetch/extraction status and failure.
- `bm_document_versions`, `bm_document_identifiers`, `bm_document_relations`, `bm_document_provenance`, `bm_document_texts`.
- Een transactional outbox (`bm_outbox_events`) voor indexing/extraction.

Houd `bm_documents` voorlopig als compatibiliteitsprojectie voor bestaande UI. Bewaar niet alleen nieuwe velden in de bestaande `metadata`-JSONB, want die kan geen versie-/raw-/asset lifecycle afdwingen.

## Stap 2 — Introduceer connector-page contract

**Aanpassen:** `src/lib/sources/types.ts`; nieuwe server-only modules onder `src/lib/archive/`.

Introduceer een contract in de trant van:

```ts
type SourcePage = {
  records: RawSourceRecord[];
  nextCursor: string | null;
  upstreamTotal: number | null;
  hasMore: boolean;
  watermark: string | null;
  retryAfterMs?: number;
};
```

Regels:

- De connector retourneert raw records + paginationbewijs; normalisatie gebeurt daarna.
- `hasMore` komt uit een officiële cursor/total, niet uit `batch.length < 100`.
- Checkpoint commit pas nadat alle records uit die pagina raw zijn opgeslagen.
- Geef per bron een stabiele sortering en een overlap-window voor late wijzigingen.
- Gebruik source/external ID en raw hash als idempotency key.

Migreer eerst één adapter (Tweede Kamer) end-to-end; laat het oude `DocumentSourceAdapter` pad tijdelijk naast de nieuwe pipeline lopen voor vergelijking.

## Stap 3 — Verplaats limits uit requests

**Aanpassen:**

- `src/lib/sources/adapters.ts`
- `src/lib/sources/tweede-kamer-syncfeed.ts`
- `src/app/api/sources/sync/route.ts`
- `src/app/api/cron/daily-sync/route.ts`

Concrete wijzigingen:

1. Laat `/api/sources/sync` geen volledige historie of assetextractie uitvoeren. Het endpoint start alleen een approved job en retourneert run ID/status.
2. Verwijs `maxPages` en extractielimieten naar server-only source-config/feature flags; behoud kleine interactieve limits als UI guard.
3. Geef `since` ook door aan NL-connectors. De huidige route parseert het maar geeft bij NL alleen `dateFrom` door (`route.ts:179-182`).
4. Vervang `.data/tk-syncfeed.json` door `bm_sync_checkpoints`; de huidige file is een stateless-deployment risico.
5. Houd TK 365-dagen bootstrap voor incremental mode, maar maak een aparte backfill job voor 2008–nu.
6. Laat de cron scheduler jobs enqueueën. De huidige Node route heeft `maxDuration = 300` en is geen betrouwbare backfill worker.

## Stap 4 — Backfill job shape

**Nieuwe bestanden (suggestie):**

- `src/lib/archive/jobs/backfill.ts`
- `src/lib/archive/jobs/incremental.ts`
- `src/lib/archive/jobs/extract-text.ts`
- `src/lib/archive/jobs/reconcile.ts`
- `src/lib/archive/queue.ts`
- `scripts/run-archive-backfill.mts` (operator tool, bescherm met explicit source/window)

Input:

```text
sourceId, streamKey/collection, mode, dateFrom/dateTo,
checkpointId, pageBudget, rateBudget, dryRun
```

Per page:

1. laad/advisory-lock checkpoint;
2. haal één source page op met timeout;
3. persist raw records/assets metadata;
4. normaliseer naar versioned document records;
5. enqueue assets/text/index outbox events;
6. commit counters + cursor atomair;
7. release/schedule volgende batch.

Foutbeleid:

- 429/5xx: exponential backoff met jitter, respecteer `Retry-After`;
- netwerk/timeout: retry met pogingenteller;
- 4xx/schema: classifyer terminal of tijdelijk; terminal naar DLQ;
- content-extractie mag de metadata-progress niet blokkeren;
- pause/cancel is mogelijk tussen pages; resume gebruikt hetzelfde checkpoint.

Begin met één maand en host concurrency 1–2. Vergroot pas na vergelijking met upstream total.

## Stap 5 — Algemene content/extractie

**Refactor/uitbreiden:** `src/lib/sources/tweede-kamer-resource.ts` naar server-only extractor(s), bijvoorbeeld `src/lib/archive/extraction/`.

Te implementeren:

- download naar private object storage met checksum, max file policy en content-type sniffing;
- HTML clean + boilerplate removal;
- PDF native text; OCR-queue voor gescande PDF;
- DOCX/ODT parser;
- BWB toestand-XML en STOP/IMOP structural text;
- resultaat in `bm_document_texts` met extractor-versie, quality en failure reason.

De huidige `documents/pdf` route is alleen een safe display proxy, geen archive storage. Behoud host allowlist en voeg geen open fetch relay toe.

## Stap 6 — Zoekpad omschakelen

**Aanpassen:**

- `supabase/migrations/001_initial.sql` (via nieuwe additive migration, niet wijzigen in-place)
- `src/lib/data/live-store.ts`
- `src/lib/data/repository.ts`
- nieuwe `src/app/api/search/route.ts`

Concrete wijzigingen:

- Bouw FTS op actieve **volledige** `bm_document_texts`/documentversies, met GIN en Nederlandse configuratie.
- Maak server-side search met filters + keyset/cursor pagination de standaard; client-cache blijft voor snelle lists/facetten.
- Gebruik de bestaande `bm_search_documents` alleen als overgangspunt: hij zoekt wel de database, maar de standaard `repository.search()` gebruikt nu de lokale cache.
- Voeg per result `contentAvailability`, `version`, indexed-at en provenance/source URL toe.

Embeddings zijn optioneel na FTS: de huidige RAG (`src/lib/assistant/rag.ts`) is lexical en haalt context uit samenvattingen. Voeg pas `pgvector` chunks toe als toegang, kosten en providerbeleid zijn goedgekeurd.

## Stap 7 — Completeness metrics en admin

**Aanpassen:** `src/app/admin/sources/page.tsx`, `src/app/api/sources/sync/route.ts`; maak ook een archive-status API.

Rapporteer per bron + collection + coverage window:

- `upstream_total`, `raw_records`, `canonical_documents`, `active_versions`;
- `new`, `changed`, `tombstoned`, `duplicate`, `rejected`;
- asset download %, full-text %, OCR %, index %;
- oudste/nieuwste source date, checkpoint/watermark, cursor-lag;
- last attempted/successful run, duration, retry/DLQ count;
- reconciliation delta en verklaring/status.

Berekening:

```text
metadata coverage = unique active raw source records / upstream total
text coverage     = active documents with successful text / active documents
index coverage    = active document versions indexed / active document versions
```

Alle percentages tonen de exacte collection/query en datumrange. Als de upstream geen betrouwbare total geeft, toon “onbekend”, niet “100%”.

## Validatie en rollout

1. Unit tests: cursor progression, idempotency, raw hash/versioning, tombstone, retry classification.
2. Connector contract tests met opgenomen XML/JSON fixtures voor TK, KOOP en BWB.
3. Staging: één maand per bron; vergelijk upstream total, sample metadata, assets en extracted text.
4. Backfill per periode; reconcile na elk window.
5. Dual-write + read-only archive search vergelijken met huidige UI.
6. Schakel server search in achter feature flag; monitor latency, result parity en index lag.
7. Pas na menselijke go/no-go: productie backfill en continue scheduler activeren.

## Niet doen

- Verhoog niet simpelweg `MAX_PAGES_PER_SOURCE_SYNC` of 300-second cron totdat “alles” lijkt binnen te komen.
- Gebruik geen browser localStorage of in-memory status als archive checkpoint.
- Verwijder geen gewijzigde bronversies; markeer tombstones en behoud provenance.
- Beschouw `summary` of de eerste 20.000 geëxtraheerde tekens niet als volledige inhoud.
- Voeg geen bulk scraping, betaalde bron of credentials toe zonder registry- en human approval.
