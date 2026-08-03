# Overheidsarchief — Masterplan Beleidsmonitor

**Datum:** 3 augustus 2026  
**Bronnen:** Source Discovery Agent + Source Integration Agent  
**Machineleesbaar register:** [`source-register.json`](./source-register.json)  
**Uitvoerbaar runbook:** [`INTEGRATION_AGENT_RUNBOOK.md`](./INTEGRATION_AGENT_RUNBOOK.md)  
**Onderliggende rapporten:** [`SOURCE_DISCOVERY_REPORT.md`](./SOURCE_DISCOVERY_REPORT.md), [`FULL_ARCHIVE_IMPLEMENTATION_PLAN.md`](./FULL_ARCHIVE_IMPLEMENTATION_PLAN.md)

> **Bewijsregel:** “gebruikt” of “limiet” alleen wanneer code of een expliciete openbare Polpo-uitspraak dit onderbouwt. Polpo-productclaims zijn dekkingsclaims, geen bewijs van endpoints of historische compleetheid. Conflicten tussen discovery en architectuur worden beslecht in het voordeel van **codefeiten**.

---

## 1. Managementsamenvatting

De Beleidsmonitor heeft al **16 directe bronintegraties** (6 NL, 10 EU), maar synchroniseert een **recente, begrensde catalogus** — geen volledig overheidsarchief. De primaire oorzaken zijn harde datumvensters (KOOP vanaf 2025, BWB vanaf 2026, TK SyncFeed bootstrap ~365 dagen), pagina-limieten (`MAX_PAGES_PER_SOURCE_SYNC = 10` → max. ~1.000 records/bron/run), beperkte tekstextractie (max. 25 TK-resources, 15 MiB / 25 PDF-pagina’s / 20.000 tekens), en een UI die maximaal **3.000** recente NL-documenten hydrateert in plaats van de volledige database te doorzoeken.

Polpo claimt publiekelijk TK, EK, Rijksoverheid, Stb/Stcrt, EU, alle provincies, 30+ gemeenten, media en 200+ stakeholders. Er is **geen codebewijs** voor een Polpo-relatie met deze repo; de vergelijking is functioneel, niet technisch. De grootste productkloof is **decentraal bestuur** (ORI, CVDR, gerichte lokale bekendmakingen) en daarna **stakeholders/media**.

**Gewenste toestand:** brongetrouw archief met immutable raw capture, versioneerde metadata, asynchrone full-text extractie, duurzame cursors, en server-side zoeking over het complete archief. **Eerste uitvoeringspad:** registry + jobmodel → raw storage → gecontroleerde backfill van TK / KOOP OEP / BWB → full-text workers → FTS als primaire search → coverage-metrics. Nieuwe bronnen (WGK, CVDR, ORI) pas na legal/product-approval.

---

## 2. Bronnenregister

Volledige tabel. Statuscodes: **gebruikt** = adapter actief; **afgeleid** = label op gedeelde KOOP-query; **partial** = proxy/onvolledig; **niet gebruikt** = endpoint beschikbaar, geen adapter. Polpo-kolom: alleen publiek productbewijs of “onbekend/hypothese”.

| Bron | Organisatie | Endpoint | Type | Documenttypen | Full text | Historie | Update | Beperkingen | Polpo | Status in app |
|---|---|---|---|---|---|---|---|---|---|---|
| Tweede Kamer Open Data | Tweede Kamer | OData v5 + SyncFeed | OData/Atom | stukken, zaken, activiteiten, stemmingen | resource-download; app beperkt | ca. 2008+ | change feed | fair use; cursor vereist | publiek genoemd | **gebruikt** (SyncFeed primair) |
| Eerste Kamer | EK / KOOP | `repository.overheid.nl/sru` | SRU | parlementaire publicaties | links; niet opgehaald | via KOOP | `dt.modified` | geen eigen open API; phrase-filter | publiek genoemd | **afgeleid** via KOOP |
| Officiële Bekendmakingen (OEP) | KOOP/Logius | `repository.overheid.nl/sru` | SRU | Stb, Stcrt, Trb, lokaal, parlementair | manifests beschikbaar; app metadata-only | ruime historie | `dt.modified` | fair use; 100/page | Stb/Stcrt genoemd | **gebruikt** |
| Rijksoverheid-publicaties | KOOP/Logius | zelfde SRU | SRU | ministeriële publicaties | metadata-only | via OEP | `dt.modified` | creator-filter heuristisch | publiek genoemd | **afgeleid** |
| Internetconsultatie | Overheid.nl | REST openconsultaties | REST XML | open consultaties | titel/meta | historie niet via huidige code | poll | alleen open; geen paginering | niet expliciet | **gebruikt** |
| Wetten.nl / BWB | KOOP/Logius | SRU `x-connection=BWB` | SRU | wetten, toestanden | XML-URL opgeslagen; niet opgehaald | BWB-historie | `dcterms.modified` | default date 2026 | onbekend | **gebruikt** |
| Wetgevingskalender | KOOP/Logius | SRU `wgk` / `eur` | SRU | NL-voortgang, EU-implementatie | metadata | onbekend | polling mogelijk | geen adapter | onbekend | **niet gebruikt** |
| Open Overheid / Woo | KOOP/Logius | open.overheid.nl | portaal + OAuth-aanlever | Woo, adviezen, rapporten | bronafhankelijk | gefaseerd | publicatie | consumer-collectie valideren; OAuth ≠ leeskanaal | onbekend | **niet gebruikt** |
| Lokale bekendmakingen | KOOP/Logius | OEP SRU | SRU | gemeente-/provincie-/waterschapsblad | PDF/XML vaak beschikbaar | collectiehistorie | `dt.modified` | huidige adapter niet gebiedgericht | regio-claim Polpo | technisch indirect |
| CVDR | KOOP/Logius | SRU `x-connection=cvdr` | SRU | decentrale regelingen | XML | historisch + actueel | polling | schema verifiëren | onbekend | **niet gebruikt** |
| Open Raadsinformatie (ORI) | VNG-ecosysteem | `api.openraadsinformatie.nl/v1/elastic/` | zoek-API | agenda’s, moties, besluiten | origin-links | deelnemers | indexafhankelijk | niet alle gemeenten; licentie valideren | provincies/30+ gemeenten geclaimd; endpoint onbewezen | **niet gebruikt** |
| Rijksoverheid nieuws | Rijksoverheid | rss / site | RSS/HTML | nieuws, agenda | samenvatting | kanaalafhankelijk | feed | geen documentarchief | als overheid genoemd | **niet gebruikt** |
| LiDO | KOOP/Logius | linkeddata.overheid.nl | linked data | relaties | n.v.t. | bronafhankelijk | onbekend | deels credentials | onbekend | **niet gebruikt** |
| data.overheid.nl | KOOP/Logius | data.overheid.nl | catalogus | dataset-metadata | n.v.t. | catalogus | catalogus | discovery, geen realtime feed | onbekend | **niet gebruikt** |
| Have Your Say | EC | BRP API | REST JSON | consultaties, IA | meta/link | ca. 2015+ | status poll | default ACTIVE | EU genoemd | **gebruikt** |
| EUR-Lex / Cellar / OJ | Publications Office | Cellar SPARQL | SPARQL | COM, SWD, recht, OJ | link-only | ca. 2000+ selectief | date query | CELEX-hiaten; SIG-reject | EU genoemd | **gebruikt** |
| Commission Work Programme | EC / PO | Cellar proxy | SPARQL | COM/ANN | meta/link | ca. 2020+ | dagelijks | titelheuristiek | EU genoemd | **gebruikt** |
| EP Open Data | EP | `data.europarl.europa.eu/api/v2` | REST | commissie/plenair/aangenomen | PDF-URL soms; niet opgehaald | jaarfilter | poll | 20/endpoint | EU genoemd | **gebruikt** |
| EP Legislative Observatory | EP | `/procedures` + OEIL | REST-proxy | proceduremeta | metadata-only | bron ouder; app gefilterd | poll | publicatiedatum = syncmoment | EU genoemd | **gebruikt** |
| Council Register | Raad | Cellar NOTE-proxy | SPARQL-proxy | raadstukken | meta/link | beperkt | poll | directe SPARQL 404; bot-block | EU genoemd | **partial** |
| Delegated Acts Register | Commissie | Cellar DELEG-proxy | SPARQL-proxy | gedelegeerde handelingen | meta/link | ca. 2017+ | poll | geen bulk REST | EU genoemd | **gebruikt** |
| Comitology Register | Commissie | Cellar IMPL-proxy | SPARQL-proxy | uitvoeringsdocs | meta/link | beperkt | poll | proxy onvolledig | EU genoemd | **partial** |

**Infrastructuur-clusters (niet 16 losse systemen):** (1) KOOP SRU deelt EK, Rijksoverheid, OEP, lokaal; (2) Cellar SPARQL deelt EUR-Lex, OJ, CWP, Council/DELEG/IMPL-proxies; (3) EP Open Data deelt Observatory-procedures.

Live probes (2026-08-03, HTTP 200): TK OData `$Metadata`, TK SyncFeed, KOOP SRU explain, BWB/WGK explain, Internetconsultatie REST, HYS API, Cellar SPARQL landing, ORI Elastic, robots van open.overheid.nl en zoek.officielebekendmakingen.nl. IC `/rss` gaf 200 als HTML — niet als bewezen RSS behandelen.

---

## 3. Gap-analyse

### 3.1 Productdekking vs. Polpo (publiek) vs. app

| Domein | Beschikbaar bij bron | Polpo publiek | App synchroon | Oordeel |
|---|---|---|---|---|
| Parlementair | TK OData+SyncFeed; EK via KOOP | TK/EK | TK goed; EK heuristisch | Verbeter KOOP-selectie/dedup; geen fake EK-API claimen |
| Officiële publicaties | OEP SRU + manifests | Stb/Stcrt | breed, metadata-only, datum ≥2025 | Full-text + watermarks + backfill ontbreken |
| Wetgeving | BWB, CVDR, WGK | niet specifiek | alleen BWB (default ≥2026) | WGK/CVDR toevoegen; BWB backfill |
| Vroege beleidsfase | IC, HYS, CWP, WGK | algemeen | IC open-only + HYS + CWP | IC-historiek/bijlagen + WGK |
| Woo / open overheid | open.overheid.nl | Rijksoverheid | KOOP-afgeleide query | Consumer-collectie valideren; geen OAuth-aanlever als leespad |
| Decentraal | OEP lokaal, CVDR, ORI | alle provincies, 30+ gemeenten | hoogstens ruis in OEP | **grootste productgap** |
| Stakeholders/media | per org RSS/API | 200+ + media | geen adapters | tweede grootste gap; catalogus + ToS per bron |
| EU-proces | Cellar, HYS, EP, registers | EU | 10 adapters, metadata/proxy | overlap, geen betrouwbare procedure-koppeling/full text |

### 3.2 Architectuur-gaps (codefeit)

| Dimensie | Codefeit | Ontbreekt |
|---|---|---|
| Historie | TK bootstrap 365d; KOOP `2025-01-01`; BWB `2026-01-01`; IC open-only | jaar-range backfill, coverage-contract |
| Incrementaliteit | TK cursor in `.data/tk-syncfeed.json`; overige `lastSync` module-lokaal; NL-route negeert `since` | duurzame checkpoints; `since` doorgeven |
| Paginering | max 10 pagina’s; stop bij batch `<100` | total/cursor-einde; checkpoint per pagina |
| Raw/versies | upsert `bm_documents` op `(source, external_id)` | immutable raw, version chain, tombstones |
| Full text | alleen TK-pad, productcaps | algemene asset/extract queue |
| Zoeking | UI = 3.000-cache; FTS RPC bestaat maar is niet primair | server-side archive search |
| Observability | runtime status / console | persistente runs, DLQ, SLO’s, coverage % |

---

## 4. Doelarchitectuur

### 4.1 Ontwerpprincipe

Bronrespons, publicatie en zoekdocument zijn drie verschillende zaken. Een connector mag nooit inhoud weggooien omdat normalisatie of extractie tijdelijk faalt.

### 4.2 Lagen

1. **Raw source data (immutable landing)**  
   Tabellen: `bm_sources`, `bm_sync_runs`, `bm_sync_checkpoints`, `bm_raw_records`, `bm_raw_assets`.  
   Bewaar request-identiteit (zonder secrets), HTTP-status, content-type, hash, fetched-at, raw JSON/XML (object storage of JSONB). Binaries in private Supabase Storage/S3; content-addressable hashes.

2. **Genormaliseerde metadata**  
   `bm_documents_v2`, `bm_document_versions`, `bm_document_identifiers`, `bm_document_relations`, `bm_document_provenance`.  
   Stable key bron+external_id; canonical UUID voor logische publicatie; append-only versies; provenance + rights/access.

3. **Volledige documenttekst**  
   `bm_document_texts`: version_id, extractor-versie, tekst, quality, OCR-flag, hash, failure reason.  
   Pipeline: download → type/size check → HTML clean → PDF native → OCR → DOCX/ODT → XML/STOP/BWB → language → chunks.  
   Bestaande TK-extractor als startpunt, **los van** HTTP-sync en zonder productcaps (25/15MiB/25p/20k).

4. **Zoekindex**  
   Fase A: PostgreSQL FTS (`tsvector` + GIN) over actieve metadata + full text; server API als standaard.  
   Fase B (optioneel): Meilisearch/OpenSearch via outbox; Postgres blijft source of truth.  
   Indexeer chunks voor highlights; toon index-lag en indexed-version.

5. **Embeddings / semantische index**  
   Huidige RAG is lexical over `summary` (`src/lib/assistant/rag.ts`) — geen vectorstore.  
   Pas na FTS-kwaliteit optioneel `pgvector`: chunk embeddings, model/version, access filter; hybride retrieval met bron-URL + version cite.

### 4.3 Dataflow

```text
Source registry → connector → raw record/asset + sync checkpoint
   → normalizer/versioner → canonical document + provenance/relations
   → asset/text worker → full text + chunks + quality outcome
   → transactional outbox → FTS / semantic index
   → server search API (ACL + filters + cursor) → product result/detail
```

Elke pijl is retrybaar en idempotent op `source_record_key`, content hash, `document_version_id` en index version. Mislukte extractie → zichtbaar “metadata-only / extraction failed”, geen verlies van raw.

### 4.4 Stackrollen

| Component | Rol |
|---|---|
| Next.js | admin/API/search/status — **niet** langlopende backfill (`maxDuration = 300`) |
| Supabase Postgres | metadata, jobs, FTS, RLS, eventueel pgvector |
| Supabase Storage | private binaries + signed URLs |
| Worker/queue | pg-boss of beheerde queue; cron enqueue’t alleen |
| Outbox | `bm_outbox_events` voor index/extract reproduceerbaar |
| Admin | coverage, checkpoint, lag, text/index %, DLQ |

---

## 5. Implementatieplan fasen 1–6

### Fase 1 — Inventarisatie
- Registry per bron: eigenaar, API/collection, formats, licence/ToS, auth, pagination, official total-query, update/delete, rate, historie, manifestations.
- Read-only probes op bestaande adapters: totalen, response-shape, cursor/paging.
- Coverage-contract per bron: collectie, vanaf wanneer, typen, accessklasse.
- **Exit-gate:** product/legal keurt scope; geen connector/backfill zonder approval.

### Fase 2 — Register/prioritering
- Migraties: registry + job/checkpoint-tabellen (`003_archive_pipeline.sql` of equivalent).
- Verplaats defaults (`2025-01-01`, page size, extract caps) naar per-source config/feature flags.
- Connector-contract `listPage(): SourcePage` met `records`, `nextCursor`, `upstreamTotal`, `watermark`, `hasMore`, `retryAfter`.
- Admin: coverage + runhistorie i.p.v. alleen in-memory `getStatus()`.
- **Exit-gate:** infra keurt storage/queue/retention/kosten.

### Fase 3 — Historische backfill
- Start: **Tweede Kamer → KOOP OEP → BWB** (zie §7).
- Per bron/collectie/maand-window; pause/resume/cancel-safe; checkpoint **na** raw opslag.
- Parallelisme 1–2/host; backoff op 429/5xx; einde op officiële cursor/total, **niet** `batch.length < 100`.
- **Exit-gate:** pilot reconcile upstream vs archive; handmatige goedkeuring vóór opschalen.

### Fase 4 — Volledige indexering
- Download toegestane manifests; checksum + origineel bewaren.
- Extractors: HTML, PDF, DOCX/ODT, XML/STOP/BWB; OCR alleen indien nodig.
- Server-side archive search; UI weg van 3.000-cache als zoekbron.
- Zelfde version ID in FTS/embeddings.
- **Exit-gate:** security/legal keurt contentopslag, signed URL, OCR/AI.

### Fase 5 — Continue sync
- Duurzame cursor/watermark, overlap-window, deterministic sort, reconciliation.
- Wijziging = nieuwe versie; tombstone markeert withdrawn zonder bewijs te wissen.
- Cron = scheduler; queue doet pages/assets/text.
- TK: verplaats `.data/tk-syncfeed.json` → `bm_sync_checkpoints` vóór productie.

### Fase 6 — Monitoring/QA
- Admin + product: coverage window, counts, last seen, text/index %, lag, bekende beperkingen.
- Dagelijkse reconciliatie: remote total vs raw, deltas, checksums, sample validation, index parity.
- SLO’s: bv. cursor-lag <24u, extractie-succes per type, 0 ongeclassificeerde terminale fouten, verklaarde verschillen.

Gedetailleerde stappen voor de Integration Agent: zie [`INTEGRATION_AGENT_RUNBOOK.md`](./INTEGRATION_AGENT_RUNBOOK.md).

---

## 6. Prioriteitenmatrix

Score 1–5 (5 = gunstig/hoog). Bij juridisch risico: 5 = laag risico. Scores = implementatieprioriteit, geen claim op volledige toegankelijkheid.

### 6.1 Archief-backfill (bestaande adapters)

| Bron | Beleid | Volume | Historie | Toegang | Complexiteit | Juridisch | Infowaarde | Prio |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Tweede Kamer SyncFeed+OData | 5 | 3 | 5 | 5 | 3 | 5 | 5 | **1** |
| KOOP OEP SRU | 5 | 2 | 5 | 5 | 3 | 4 | 5 | **2** |
| BWB SRU | 5 | 4 | 5 | 5 | 3 | 5 | 5 | **3** |
| Internetconsultatie | 4 | 5 | 2 | 4 | 2 | 4 | 4 | 4 (open-only) |
| Rijksoverheid RSS | 2 | 5 | 1 | 3 | 2 | 4 | 2 | signal-only |

### 6.2 Nieuwe connecties (na registry-approval)

| Bron | Beleid | Volume | Historie | Toegang | Complexiteit | Juridisch | Infowaarde | Prio |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Wetgevingskalender (`wgk`/`eur`) | 4 | 4 | 4 | 4 | 3 | 4 | 4 | **1 nieuw** — kleinste risico, live SRU |
| KOOP lokaal + CVDR | 5 | 2 | 5 | 5 | 3 | 4 | 5 | **2 nieuw** — decentrale regelgeving |
| Open Raadsinformatie | 5 | 3 | 3 | 3 | 4 | 3 | 5 | **3 nieuw** — richting regio-propositie; dekking ≠ landelijk |
| Open Overheid/Woo consumer | 4 | 3 | 3 | 3 | 4 | 3 | 4 | 4 — eerst collectie/juridischt valideren |
| Stakeholderfeeds (RvS, SER, CBS, …) | 3 | 4 | 2 | 3 | 3 | 3 | 3 | 5 — catalogus + ToS; niet “Polpo’s 200+” claimen |

---

## 7. Concrete aanbevelingen (expliciete antwoorden)

### 7.1 Welke sync-limieten verwijderen of vervangen?

| Limiet | Plaats | Actie |
|---|---|---|
| `MAX_RESOURCE_ENRICH_PER_SYNC = 25` | `src/lib/sources/adapters.ts:40` | Uit interactieve sync; → asset/extract queue |
| `MAX_PAGES_PER_SOURCE_SYNC = 10` | `src/lib/sources/adapters.ts:44` | Niet “∞” in HTTP; → durable backfill jobs; klein page budget voor incremental UI |
| `MAX_PAGES_PER_SYNC = 20` (TK) | `tweede-kamer-syncfeed.ts:25` | Behoud als worker batch; loop tot caught-up via scheduler |
| `BOOTSTRAP_LOOKBACK_DAYS = 365` | `tweede-kamer-syncfeed.ts:27` | Behoud voor snelle incremental; aparte backfill vanaf 2008 |
| Defaults `2025-01-01` / `2026-01-01` / `2025-07-01` | `officiele-bekendmakingen.ts:169`, `bwb.ts:183`, `rijksoverheid.ts:51` | Geen verborgen defaults; approved coverage-start + mode `incremental`/`backfill` |
| EU `maxPages` max 5 | `src/app/api/sources/sync/route.ts:82` | UI-guard behouden; worker mag batches vanuit checkpoint |
| 15 MiB / 25 pagina’s / 20.000 chars | `tweede-kamer-resource.ts:5-9` | Alleen preview; archive worker volledig/segmentgewijs |
| Client 3.000 rows | `live-store.ts:173` | UI-cache OK; nooit zoek-/coveragegrens |
| Cron `maxDuration = 300` | `cron/daily-sync/route.ts` | Alleen job enqueue; geen volledige backfill in HTTP |
| NL `since` niet doorgegeven | `sync/route.ts:179-182` | Doorgeven aan connectors |

**Niet doen:** limieten blind verhogen in de webrequest tot “alles lijkt binnen te komen”.

### 7.2 Hoe historische backfills veilig uitvoeren?

Één `backfill_run` per `(source, collection, time-window)`. Worker: stabiele oplopende volgorde → raw write → pas daarna checkpoint. Overlap op grenzen; dedup op source key + raw hash; exponential backoff + jitter; host concurrency 1–2; circuit breaker; DLQ. Assets los van metadata. Start canary: één bron, één maand. Feature flags: `ARCHIVE_PIPELINE_ENABLED`, `SOURCE_<ID>_BACKFILL_ENABLED`.

### 7.3 Welke drie bronnen eerst (backfill van bestaande)?

1. **Tweede Kamer** — officiële incremental feed, resources, procesmetadata; eerst cursor duurzaam maken.  
2. **KOOP Officiële Publicaties** — Stb/Stcrt/Trb/parlementair; startpunt manifests.  
3. **BWB** — geconsolideerde regelgeving; toestand-XML URL al in metadata (`bwb.ts:161-167`).

### 7.4 Welke nieuwe bronnen eerst verbinden?

1. **Wetgevingskalender (`wgk` + `eur`)** — live SRU, klein risico, hoge signaalwaarde.  
2. **Gerichte KOOP lokale bekendmakingen + CVDR**.  
3. **ORI** — na schema/dekking/licentie-validatie.

### 7.5 Hoe volledigheid meten?

Scope statement verplicht: collectie × datumrange × typefilters × accessklasse.

```text
metadata coverage = unique active raw source records / upstream total (zelfde query)
text coverage     = active docs with successful text / active docs
index coverage    = active versions indexed / active versions
```

Plus: raw/normalized success, oldest/newest, cursor-lag, reconcile-delta, duplicate/tombstone. Geen betrouwbare upstream total → status **“onbekend”**, niet “100%”.

### 7.6 Hoe coverage zichtbaar maken?

`/admin/sources`: per bron coverage-contract, upstream/archive count, periode, last success/attempt, checkpoint, lag, text/index %, fouten.  
Productzoeking: scope-label (“geïndexeerd t/m…”, “metadata-only”, “alleen open consultaties”) + filters op source/access/content availability.

### 7.7 Pad van subset → volledig continu archief

```text
registry → checkpointed raw capture → versioned normalization
  → queued assets/text → complete server-side index → paginated search API
```

`bm_documents` tijdelijk als compatibiliteitsprojectie; nieuwe archive-tabellen = bron van waarheid. Dual-write/dual-read tot archive search parity; daarna feature-flag omschakeling.

---

## 8. Agentopzet en human approval gates

| Rol | Verantwoordelijkheid | Uitvoer | Gate |
|---|---|---|---|
| **Source Discovery Agent** | Registry, officiële validatie, licence/auth/rate/pagination/historie, acceptance criteria | Registry rows, probebewijs, prioriteit, open risico’s | Legal/product approval vóór scope |
| **Source Integration Agent** | Connector, raw capture, checkpoints, normalisatie, backfill, extractie, reconcile, metrics | Code, migraties, runbook-uitvoering, coverage report | Infra/security vóór storage/queue/prod; human review reconcile vóór rollout |

Discovery mag **niet** zelfstandig bulkopslag of scraping goedkeuren. Integration verhoogt **geen** limieten en start **geen** backfill zonder goedgekeurde registry-config en infrastructuurbudget.

### Human approval checklist (samenvatting)

**Legal/content:** licentie/fair-use per collectie; besluit binaries/PII/Woo/retention; geen credentials in registry; OCR/LLM/embedding-beleid.  
**Product/security/infra:** coverage-definitie; kostenprognose Storage/queue/index; RLS/private buckets/signed URLs; SLO’s + DLQ-eigenaar.  
**Productie:** staging reconcile + sample QA; rate/concurrency flags; migratie/rollback/dual-write; go/no-go per bron; cron activeert alleen approved sources.

---

## 9. Polpo: bewijs vs. hypothese

| Claim | Status |
|---|---|
| Polpo volgt TK, EK, Rijksoverheid, Stb/Stcrt, EU, provincies, 30+ gemeenten, 200+ stakeholders | **Publiek productbewijs** (polpo.com dashboards) |
| Polpo gebruikt KOOP SRU / ORI / TK SyncFeed / Cellar / RSS | **Hypothese** — niet bewezen |
| Deze repo is Polpo, fork of klantimplementatie | **Niet aantoonbaar** — geen `Polpo`-vermelding in code/docs; product heet Beleidsmonitor |
| App kan Polpo’s regio-/stakeholderdekking evenaren zonder nieuwe bronnen | **Onjuist** — ORI/CVDR/lokale/stakeholder adapters ontbreken |

---

## 10. Pointers voor uitvoering

| Deliverable | Pad |
|---|---|
| Dit masterplan | `docs/research/OVERHEIDSARCHIEF_MASTER_PLAN.md` |
| Machineleesbaar bronregister | `docs/research/source-register.json` |
| Discovery-rapport | `docs/research/SOURCE_DISCOVERY_REPORT.md` |
| Architectuur/implementatieplan | `docs/research/FULL_ARCHIVE_IMPLEMENTATION_PLAN.md` |
| Integration Agent runbook | `docs/research/INTEGRATION_AGENT_RUNBOOK.md` |

**Eerste Integration-acties (runbook Stap 0–3):** baseline vastleggen → archive-tabellen → `SourcePage`-contract op TK → limieten uit HTTP-pad + TK-cursor naar DB → canary backfill één maand.
