# Volledig overheidsarchief — implementatieplan

**Scope:** Nederlandse beleidsmonitoring; EU wordt apart benoemd waar de huidige gedeelde infrastructuur gevolgen heeft.  
**Onderzoeksbasis:** implementatie in deze repository, geraadpleegd op 2026-08-03. Claims over Polpo zijn bewust niet als feit gepresenteerd.

## 1. Managementsamenvatting

De applicatie synchroniseert nu een **recente, kleine catalogus**, geen volledig overheidsarchief. De primaire oorzaken zijn harde datumvensters, begrensde pagina-rondes, beperkte tekstextractie en een opslag-/UI-pad dat alleen een recente client-cache toont:

- NL-adapters vallen zonder parameter terug op `2025-01-01` (KOOP), `2026-01-01` (BWB) of `2025-07-01` (Rijksoverheid); de Tweede Kamer-SyncFeed start bewust ongeveer 365 dagen terug in plaats van in 2008. Zie `src/lib/sources/officiele-bekendmakingen.ts:169`, `bwb.ts:183`, `rijksoverheid.ts:51` en `tweede-kamer-syncfeed.ts:24-29`.
- Een NL-sync haalt maximaal tien pagina's per bron op (`MAX_PAGES_PER_SOURCE_SYNC = 10`), met de aanname dat een korte pagina `<100` eind van bron betekent. Dat is maximaal circa 1.000 records, maar is onjuist als een bron een andere paginaomvang, instabiele sortering of server-side limiet hanteert. `src/lib/sources/adapters.ts:40-44,163-173`.
- Slechts maximaal 25 Tweede Kamer-resources per synchronisatie krijgen tekstextractie. PDF's worden bovendien beperkt tot 15 MB, 25 pagina's en 20.000 tekens; DOCX en afbeeldingen worden niet uitgelezen. `src/lib/sources/adapters.ts:37-69` en `tweede-kamer-resource.ts:4-9,62-69`.
- Per document wordt nu één rij met `summary` en `body_text` opgeslagen. De rij bevat geen immutable raw response/binary, content-hash, versiehistorie, fetch-log, cursor/checkpoint of verwijderstatus. `supabase/migrations/001_initial.sql:65-84`.
- De product-UI hydrateert maximaal 3.000 recente NL-documenten; de standaardzoekfunctie zoekt die cache, niet de hele database. PostgreSQL full-text search bestaat als optionele RPC, maar is niet de primaire `repository.search()`-route. `src/lib/data/live-store.ts:160-177,780-820` en `src/lib/data/repository.ts:246-249,301-313`.

**Gewenste toestand:** een brongetrouw, herhaalbaar archief waarin iedere geautoriseerde bron zijn raw metadata, manifeste bestanden en afgeleide platte tekst behoudt; waarin incremental sync via duurzame cursors werkt; waarin historische backfills los van de webrequest lopen; en waarin productzoeking een index over het complete archief gebruikt.

**Kernstappen:** (1) maak een persistent source registry en job/checkpoint-model, (2) introduceer raw object storage + versieerbare normalisatie, (3) backfill de drie hoogste-waardebronnen gecontroleerd, (4) extraheer volledige tekst asynchroon, (5) schakel zoeking om naar server-side FTS/hybride search, en (6) meet en toon volledigheid, vertraging en fouten per bron.

## 2. Gap-analyse framework

| Dimensie | Beschikbaar bij bron (te valideren per bron) | Polpo | Onze huidige sync — codefeit | Ontbreekt / risico |
|---|---|---|---|---|
| Bronregister | Officiële API's, SRU-collecties, feeds en manifests | TBD / hypothese | Zes NL-adapters zijn statisch geregistreerd in `sourceAdapters` | Geen persistent register met eigenaar, licentie, capabilities, schema/health en prioriteit |
| Historie | TK SyncFeed vanaf 2008; KOOP/BWB SRU zijn pagineerbaar | TBD | TK bootstrapt bij 365 dagen; KOOP vanaf 2025-01-01; BWB vanaf 2026-01-01; IC retourneert alleen open consultaties | Geen volledigheidsdoel, jaar-range backfill of durable job |
| Incrementaliteit | Feed-cursor of `modified` watermark | TBD | TK bewaart `skiptoken` in `.data/tk-syncfeed.json`; andere NL-adapters houden `lastSync` alleen module-lokaal bij | Cursor kan op stateless deployment verdwijnen; NL API-route negeert `since` |
| Paginering | SRU `startRecord`, OData/feeds cursors | TBD | Generieke NL-loop maximaal 10 pagina's, stopt bij batch `<100`; IC geen pagina's | Geen `total`-gebaseerde eindconditie, sorteercontract, cursor per query of checkpoint per pagina |
| Metadata | Identifiers, datums, status, organisaties, URL's | TBD | Normalisatie vult metadata en een korte `bodyText`; SRU `total` wordt alleen als runtime status gebruikt | Geen raw payload, manifestaties, veldherkomst, schema-versie of kwaliteitsstatus |
| Volledige inhoud | PDF, HTML, XML/STOP, BWB toestand-XML, bijlagen | TBD | Alleen TK-resource-pad; PDF/tekst/HTML gedeeltelijk; overige adapters houden vooral titel/type/creator | Geen algemene downloader/extractor, OCR/DOCX/XML-pad, content store of retry queue |
| Deduplicatie | Bron-ID's en domeinidentifiers | TBD | Database unique key is alleen `(source, external_id)`; UI-memory upsert alleen op `id`; EU heeft een aparte deduplicatie-functie | Geen cross-source entity resolution, canonical document of merge-audit |
| Gewijzigd/verwijderd | `modified`, feed-tombstones, statusvelden | TBD | TK parser herkent `verwijderd`, maar maakt een entry zonder raw document en verwijdert/markeert geen bestaande rij | Geen soft delete, version chain, tombstone of reprocessing bij gewijzigde binaries |
| Zoekindex | Source search en/of downloadbare inhoud | TBD | `search_vector` over title/summary/body_text is aanwezig; standaard UI zoekt lokaal | Geen gegarandeerde volledige index, index-lag, highlights/filters op heel archief |
| Observability | HTTP/rate-limit/total counts | TBD | Runtime `lastError`/`lastCount`, console waarschuwingen en client-local error list | Geen persistente jobtelemetrie, retries, dead-letter queue, alerts of SLO's |

### Concrete huidige datastroom en knelpunten

1. De browser kan `runAutoSync()` starten; die roept `/api/sources/sync` voor NL en EU aan, meestal elke 24 uur. `src/lib/sync/config.ts:3-24`, `auto-sync.ts:95-185`.
2. De NL-route accepteert wel `since`, maar geeft bij een afzonderlijke NL-bron alleen `dateFrom` en `page` door. Daardoor gaat het door de client meegestuurde incremental checkpoint verloren. `src/app/api/sources/sync/route.ts:75-84,179-182`.
3. `syncAllSources()` verwerkt bronnen serieel, haalt tijdelijke arrays op en persisteert pas aan het einde van de HTTP-request. De cron heeft maximaal 300 seconden. `src/lib/sources/adapters.ts:189-208`; `src/app/api/cron/daily-sync/route.ts:10-50`.
4. Persisteren is een upsert naar `bm_documents` op `(source, external_id)`. Dat is idempotent per bron, maar overschrijft eerder afgeleide data en bewaart geen vorige versie. `src/lib/supabase/sync-documents.ts:51-124`.
5. `search_vector` is technisch bruikbaar voor de volledige tabel, maar standaardresultaten komen uit de gehydrateerde 3.000-documentcache. Dit maakt “gevonden in de app” nadrukkelijk iets anders dan “aanwezig in het archief”.

## 3. Doelarchitectuur

### Ontwerpprincipe

Behandel een bronrespons, een publicatie en een zoekdocument als drie verschillende zaken. Een connector mag nooit inhoud weggooien alleen omdat normalisatie of extractie tijdelijk faalt.

### Lagen

1. **Raw source data (immutable landing zone)**
   - Tabellen: `bm_sources`, `bm_sync_runs`, `bm_sync_checkpoints`, `bm_raw_records`, `bm_raw_assets`.
   - Bewaar request-identiteit (zonder secrets), bron-ID, cursor/watermark, HTTP-status, headers, content-type, hash, fetched-at en raw JSON/XML in object storage of JSONB wanneer klein.
   - Sla PDF/HTML/XML/DOCX/OCR-input op in private Supabase Storage of S3-compatibele object storage; database bevat URI, hash, grootte, rights/access class en retention policy.
   - Gebruik content-addressable hashes om dezelfde binary niet opnieuw op te slaan.

2. **Genormaliseerde metadata**
   - Tabellen: `bm_documents_v2` (logische publicatie), `bm_document_versions`, `bm_document_identifiers`, `bm_document_relations`, `bm_document_provenance`.
   - Stable key: bron + external ID voor bronrecord; logische documententiteit krijgt canonical UUID. Houd bronversies append-only en geef een actieve versie aan.
   - Leg expliciet vast: published/modified/deleted dates, language, document type, organisatie, dossier/zaak, identifiers (BWB, Kamerstuk, OEP, CELEX), URLs, rights/access status en normalizer/schema-versie.

3. **Volledige documenttekst**
   - Tabel `bm_document_texts`: document_version_id, extractor-versie, taal, text, char/page count, quality, OCR flag, content hash, extracted_at en failure reason.
   - Worker-pipeline: download → malware/type/size check → HTML clean/boilerplate removal → PDF native extraction → OCR voor gescande PDF → DOCX/ODT parser → XML/STOP/BWB structural extractor → language detect → chunking.
   - Het bestaande TK-pad is bruikbaar als eerste extractor, maar moet van de syncrequest loskomen en zonder de 25/15MB/25pagina/20k-tekens-productlimieten functioneren.

4. **Zoekindex**
   - Fase 1: PostgreSQL FTS (`tsvector`) over actieve metadata + volledige tekst, met GIN, filters en cursor-paginering. Maak een server-side search API de standaard.
   - Fase 2: indien latency/volume dit vereist, een externe index (Meilisearch/OpenSearch) met dezelfde version ID en outbox/queue; PostgreSQL blijft source of truth.
   - Indexeer tekstchunks voor highlights en relevante passages, niet alleen een document-row. Maak index-lag en indexed-version zichtbaar.

5. **Embeddings / semantische index**
   - De huidige RAG is lexical retrieval over de doorgegeven `Document[]`; context gebruikt alleen `summary`, geen vectorstore. `src/lib/assistant/rag.ts:6-37`.
   - Voeg pas na FTS-kwaliteit een optionele `pgvector`-laag toe: chunk embeddings, model/version, embedding status en tenant/access filter. Retrieval is hybride (keyword + vector) en citeert altijd versie en bron-URL.

### Data flow: bron naar zoekresultaat

```text
Source registry → connector → raw record/asset + sync checkpoint
   → normalizer/versioner → canonical document + provenance/relations
   → asset/text worker → full text + chunks + quality outcome
   → transactional outbox → FTS / semantic index
   → server search API (ACL + filters + cursor) → product result/detail
```

Elke pijl is retrybaar en idempotent op respectievelijk `source_record_key`, content hash, `document_version_id` en index version. Een mislukte extractie resulteert dus in een zichtbaar “metadata-only / extraction failed”-document, niet in verlies van de bronrecord.

### Componenten passend bij deze stack

- **Next.js:** admin/API voor registry, search en status; niet als langlopende backfill worker. De huidige `maxDuration = 300` bevestigt dat grote taken niet in cron-HTTP passen.
- **Supabase Postgres:** metadata, job-status, FTS, RLS en eventueel `pgvector`; gebruik service role uitsluitend in server/worker.
- **Supabase Storage:** raw binaries en originele documenten, private bucket + signed URLs.
- **Worker/queue:** een apart Node worker (bijv. pg-boss op Postgres of een beheerde queue) voor connectorpagina's en extractie. Vercel cron triggert alleen jobs.
- **Outbox:** transactionele events na metadata/text commit om index en embeddings reproduceerbaar bij te werken.
- **Admin:** source coverage, active checkpoint, oldest/newest record, upstream total, asset/text/index-percentages, lag, retry/dead-letter en sample validation.

### Monitoring en QC

Meet per bron en per sync-run: upstream totaal, discovered, raw opgeslagen, genormaliseerd, nieuw, gewijzigd, tombstone, duplicate, asset downloaded, text extracted, OCR, indexed, failed/retried/dead-letter, duration, rate-limit/HTTP codes en watermark/cursor-lag. Valideer dagelijks monotoniciteit van cursors, duplicate ratio, datumgaten, hash-wijzigingen en steekproefgewijs source URL/asset/text.

## 4. Implementatieplan fasen 1–6

### Fase 1 — Inventarisatie

**Doel:** een gevalideerde bronlijst en een kwantitatieve nulmeting.

- Source Discovery Agent vult een registry-invoer per bron met eigenaar, API/collection, formats, licence/ToS, auth, pagination, official total-count query, update/delete semantics, rate limit, historical range en content manifestations.
- Source Integration Agent draait read-only probes op de bestaande adapters en registreert feitelijke totalen, response-shape, cursor/paging gedrag en bronvoorwaarden.
- Leg per bron een coverage-contract vast: “welke collectie, vanaf wanneer, welke documenttypen en welke accessklasse”.
- Exit-gate: product/legal bevestigen scope; geen connector/backfill voor onzeker of niet-toegestaan bulkgebruik.

### Fase 2 — Register/prioritering

**Doel:** bronbeleid machineleesbaar maken en de huidige hardcodes vervangen.

- Voeg registry- en job/checkpoint-migraties toe; verplaats defaults zoals `2025-01-01`, page size en extraction caps naar per-source config/feature flags.
- Vervang `DocumentSourceAdapter.fetchDocuments(): Document[]` geleidelijk door `listPage(): Page<RawRecord>` met `records`, `nextCursor`, `upstreamTotal`, `watermark`, `hasMore` en `retryAfter`.
- Bouw admin-status uit met coverage en runhistorie, niet alleen in-memory `getStatus()`.
- Exit-gate: infra-eigenaar keurt storage/queue/retention en kostenraming goed.

### Fase 3 — Historische backfill

**Doel:** gecontroleerd de afgesproken historie laden zonder product-sync te blokkeren.

- Start met Tweede Kamer, KOOP Officiële Publicaties en BWB (zie prioriteiten). Backfill per bron, collectie en maand/jaar-window met persistente cursor.
- Maak `backfill_run` pause/resume/cancel-safe. Commit checkpoint uitsluitend na raw opslag en idempotente metadata-upsert; herstart kan een pagina veilig opnieuw doen.
- Gebruik beperkt parallelisme per host, token bucket/backoff op 429/5xx, idempotency keys en dagelijkse quota. Pas “end of source” toe op officiële cursor/total, nooit op `batch.length < 100`.
- Exit-gate: run een pilotperiode, vergelijk upstream total versus opgeslagen records en keur afwijkingen handmatig goed vóór opschalen.

### Fase 4 — Volledige indexering

**Doel:** archiveer en doorzoek inhoud in plaats van uitsluitend metadata.

- Download alle toegestane manifests/assets; behoud origineel en checksum.
- Implementeer extractors voor HTML, PDF, DOCX/ODT en XML/STOP/BWB; OCR alleen indien native text onvoldoende is.
- Indexeer actieve documentversies server-side; maak archive search en detail-passageweergave beschikbaar. Migreer de normale UI-search weg van de 3.000-documentcache.
- Zet exact dezelfde version ID in FTS/embeddings zodat herindexeren en rollback mogelijk zijn.
- Exit-gate: security/legal keurt contentopslag, signed URL, access-class en OCR/AI-verwerking goed.

### Fase 5 — Continue sync

**Doel:** de backfill bijhouden met betrouwbare incrementals.

- Per bron: duurzame cursor/watermark, overlap-window voor late updates, deterministic sortering en reconciliation job.
- Verwerk wijziging als nieuwe documentversie; verwerking van tombstones markeert versie/logische publicatie als withdrawn, zonder historisch bewijs te verwijderen.
- Trigger cron alleen als scheduler; queue verdeelt pages/assets/text. Maak retry policy, DLQ en on-call escalatie bron-specifiek.
- Voor TK: verplaats `.data/tk-syncfeed.json` naar `bm_sync_checkpoints` vóór productie; deze lokale file is niet betrouwbaar op stateless deployments.

### Fase 6 — Monitoring/QA

**Doel:** bewijsbare dekking en operationele betrouwbaarheid.

- Toon in admin én product: coverage window, record count, “laatst gezien bij bron”, text/index completeness, source latency en bekende beperkingen.
- Draai dagelijkse reconciliatie: remote total versus raw record count, changed/deleted delta, checksum changes, random asset/text validation en zoekindex parity.
- Definieer SLO's, bijvoorbeeld cursor-lag <24 uur, extractie-succes per type, 0 ongeclassificeerde terminale fouten en verklaarde verschillen tussen upstream total en archive count.

## 5. Prioriteitenmatrix

Score: 5 = gunstig/hoog. Bij **juridisch risico** betekent 5 = laag risico. Scores zijn implementatieprioriteit, geen claim dat een bron volledig toegankelijk is.

| Bron | Beleidsrelevantie | Volume beheersbaar | Historie | Toegankelijkheid | Complexiteit | Juridisch risico | Informatiewaarde | Prioriteit / reden |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Tweede Kamer SyncFeed + OData | 5 | 3 | 5 | 5 | 3 | 5 | 5 | 1 — kern procesdata, officiële cursor en resources |
| KOOP Officiële Publicaties SRU | 5 | 2 | 5 | 5 | 3 | 4 | 5 | 2 — formele publicaties, brede historie en manifests |
| BWB / wetten.nl SRU | 5 | 4 | 5 | 5 | 3 | 5 | 5 | 3 — geconsolideerde regelgeving, duidelijke identifiers |
| Internetconsultatie | 4 | 5 | 2 | 4 | 2 | 4 | 4 | 4 — hoge signalwaarde, maar huidige API is open-only |
| Wetgevingskalender (`wgk`, `eur`) | 4 | 4 | 4 | 4 | 3 | 4 | 4 | 5 — voeg toe na registry-validatie |
| open.overheid.nl/Woo via KOOP | 4 | 3 | 3 | 3 | 4 | 3 | 4 | 6 — eerst collection/access juridisch valideren |
| Rijksoverheid RSS | 2 | 5 | 1 | 3 | 2 | 4 | 2 | Signal-only — geen archiefprioriteit |

De matrix sluit aan bij `docs/DATA_SOURCES.md:35-48`, maar de daadwerkelijke scores moeten in het registry aantoonbaar worden met probe-resultaten en juridische beoordeling.

## 6. Concrete aanbevelingen

### Welke sync-limieten verwijderen of vervangen

| Huidige limiet | Plaats | Aanbeveling |
|---|---|---|
| `MAX_RESOURCE_ENRICH_PER_SYNC = 25` | `src/lib/sources/adapters.ts:40` | Verwijder uit interactieve sync; vervang door asset/extraction queue met per-host concurrency en budget. |
| `MAX_PAGES_PER_SOURCE_SYNC = 10` | `src/lib/sources/adapters.ts:44` | Niet “oneindig” maken in een HTTP-route. Vervang door durable `hasMore/nextCursor` backfill jobs; product incremental krijgt klein configureerbaar page budget. |
| `MAX_PAGES_PER_SYNC = 20` voor TK | `src/lib/sources/tweede-kamer-syncfeed.ts:25` | Behoud als worker batchgrootte, niet als coveragegrens; checkpoint na elke pagina en loop via scheduler tot caught-up. |
| `BOOTSTRAP_LOOKBACK_DAYS = 365` | `tweede-kamer-syncfeed.ts:27` | Behoud voor snelle initial incremental mode; voeg expliciete historische TK-backfill vanaf 2008 toe. Noem de 365 dagen niet “compleet”. |
| Standaard datums 2025/2026 | `officiele-bekendmakingen.ts:169`, `bwb.ts:183`, `rijksoverheid.ts:51` | Verwijder als verborgen defaults; registreer een approved coverage-start in source config en vereis een expliciet sync-mode (`incremental`/`backfill`). |
| `maxPages` API maximum 5 voor EU | `src/app/api/sources/sync/route.ts:82` | Houd als handmatige/UI-guard; externe worker mag vanuit checkpoint veel batches uitvoeren. |
| 15 MB / 25 pagina's / 20.000 chars | `tweede-kamer-resource.ts:5-9` | Alleen voor synchronische preview. Archive worker slaat volledige allowed asset op en extracteert volledig/segmentgewijs; uitzonderingen worden meetbaar. |
| Client 3.000 rows | `src/lib/data/live-store.ts:173` | Behoud voor UI-cache, maar nooit als zoek- of coveragebegrenzing; haal resultaten via server API met pagination. |

### Historische backfills veilig uitvoeren

Maak één `backfill_run` per `(source, collection, time-window)`. De worker leest pagina's in oplopende, stabiele volgorde, schrijft raw data en update alleen daarna het checkpoint. Gebruik een overlap op grenzen, dedup op source key + raw hash, exponential backoff met jitter, host-concurrency (start 1–2), circuit breaker en dead-letter na een begrensd aantal fouten. Verwerk assets los van metadata zodat een onleesbare PDF de collection-progress niet blokkeert. Zet writes en index calls in batches met quota, toets sample/resultaat na ieder window en wees expliciet over tombstones.

### Eerste drie bronnen

1. **Tweede Kamer SyncFeed/OData** — al aanwezig, officiële incremental feed, resource URL's en rijke procesmetadata. Eerst de cursor duurzamer maken en historie apart trekken.
2. **KOOP Officiële Publicaties SRU** — al aanwezig, brede formele collectie en startpunt voor Staatsblad/Staatscourant/Tractatenblad/parlementaire publicaties.
3. **BWB SRU** — al aanwezig, hoge beleidswaarde en expliciete toestand-XML URL in de huidige adaptermetadata (`bwb.ts:161-167`).

### Volledigheid per bron meten

Gebruik naast een absolute count altijd een **scope statement**: collectie, datumrange, typefilters en accessklasse. Per slice (bijvoorbeeld maand × type) bereken:

`coverage = unique active source records archived / upstream total in exact dezelfde query`.

Rapporteer daarnaast raw success, normalized success, full-text success, indexed success, oldest/newest source date, cursor-lag, reconcile-delta en duplicate/tombstone-count. Een query zonder stabiel upstream total krijgt status “onbekend”, niet “100%”.

### Coverage zichtbaar maken

In `/admin/sources` komt per bron een statuskaart met coverage-contract, upstream/archive count, periode, “last successful/last attempted”, checkpoint, lag, text/index-percentages en actuele fouten. Het product toont in zoekresultaten de doorzochte scope (“volledig geïndexeerd t/m…”, “metadata-only”, “bron heeft alleen open consultaties”) en een filter voor source/access/content availability. Vermijd een ongedefinieerde totale catalogusteller.

### Van subset naar volledig continu archief

Vervang request-gebonden arrays en browser-localStorage als catalogusmechanisme door een persistente pipeline: registry → checkpointed raw capture → versioned normalization → queued assets/text → complete server-side index → paginated search API. De bestaande `bm_documents`-tabel kan tijdelijk compatibiliteitsprojectie zijn; de nieuwe archive-tabellen zijn de bron van waarheid.

## 7. Safe limit-removal strategy

1. Voeg `ARCHIVE_PIPELINE_ENABLED`, `SOURCE_<ID>_BACKFILL_ENABLED`, per-source page size/concurrency en extraction/OCR budgets toe als server-only feature flags.
2. Begin met canary: één bron, één maand, één worker, page batch 25–100 records en asset concurrency 1–2 per host. Vergelijk totalen vóór uitbreiding.
3. Verhoog niet de bestaande webrequest-limieten voor “alles”; laat scheduler jobs enqueueën en laat workers checkpointed batches doen.
4. Respecteer `Retry-After`; 429/5xx krijgen exponential backoff + jitter; 4xx schema/auth fouten gaan na classificatie naar DLQ. Maak timeouts, body-size en redirect policy expliciet.
5. Backpressure volgt uit queue depth, database/Storage-write latency, upstream error rate en extraction CPU. Pauzeer een bron automatisch bij overschrijding; andere bronnen blijven draaien.
6. Idempotency: `(source_id, external_id, source_version_or_hash)` voor raw/metadata; `(asset_hash)` voor objecten; `(document_version_id, extractor_version)` voor tekst; `(document_version_id, index_version)` voor index.
7. Gebruik eerst dual-write/dual-read met auditvergelijking. Schakel UI-search pas om wanneer archive search dezelfde of betere gecontroleerde resultaten levert.

## 8. Human approval checklist

### Legal, content en bronvoorwaarden

- [ ] Licentie, disclaimer, fair-use en bulkdownloadvoorwaarden per bron/collection beoordeeld.
- [ ] Besluit over opslag van originele binaries, persoonsgegevens, Woo-/noindex-documenten en retention/deletion.
- [ ] Toestemming/contract voor betaalde, auth-only of rate-limited bronnen; geen credentials in registry/broncode.
- [ ] Beleid voor OCR, LLM/embedding providers en doorgifte van documentinhoud goedgekeurd.

### Product, security en infra

- [ ] Coverage-contract en “volledig” definitie per bron goedgekeurd door product owner.
- [ ] Supabase Storage/queue/indexkosten, volumeprognose, backup en disaster recovery goedgekeurd.
- [ ] RLS/service-role ontwerp, private buckets, signed URLs, audit logging en retention getest.
- [ ] SLO's, alert-ontvanger, incidentrunbook en DLQ-eigenaar aangewezen.

### Productiewijziging

- [ ] Staging-backfill/reconciliatie en sample content QA geslaagd.
- [ ] Source-specific rate/concurrency/feature flags gevalideerd.
- [ ] Migraties, rollback/dual-write plan en index rebuild-procedure gereviewd.
- [ ] Go/no-go per bron gedocumenteerd; productiecron activeert uitsluitend approved sources.

## Twee-agent workflow

| Rol | Verantwoordelijkheid | Uitvoer | Handoff / gate |
|---|---|---|---|
| Source Discovery Agent | Registry, officiële bronvalidatie, licence/auth/rate/pagination/historie, upstream count-query en source-specific acceptance criteria | Gevalideerde registry rows, probebewijs, prioriteit en open risico's | Human legal/product approval voor scope; daarna handoff per bron |
| Source Integration Agent | Connector, raw capture, checkpoints, normalisatie, backfill, asset/text pipeline, reconciliation en product/admin metrics | Code, migraties, runbook, testresultaten, coverage report | Infra/security approval vóór storage/queue/prod; human review van reconciliation vóór rollout |

De Discovery Agent bepaalt niet zelfstandig dat bulkopslag of scraping is toegestaan. De Integration Agent verhoogt geen limits of start geen backfill zonder een goedgekeurde registry-configuratie en infrastructuurbudget.
