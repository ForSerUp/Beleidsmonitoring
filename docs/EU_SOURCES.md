# Europese databronnen — implementatiestatus

**Versie:** 2026-08-07 (P0.1 sync-diepte)  
**Doel:** Live EU-documenten uit officiële machine-readable bronnen.

## Snel starten

1. `npm run dev` met `NEXT_PUBLIC_DEMO_MODE=false`
2. **`/admin/sources`** → tab **Europese Unie** → **Alle EU-bronnen sync**
3. **`/monitoring/eu`** — documenten verschijnen na sync

Optioneel historisch: stel `EU_HISTORY_YEARS=5` in `.env` en klik **Historische sync**.

**Verify:**

```bash
npm run test:eu-identifiers
npm run test:eu-sync-depth
npm run test:ep-parliamentary-questions
npm run probe:eu-sources -- priority
npm run probe:ep-parliamentary-questions
# optioneel multi-page read-only (max 5 in probe):
npm run probe:eu-sources -- have_your_say --pages=3
# bounded depth canary (1 bron, in-memory; geen NL archive):
npm run eu:depth-sync -- --source=have_your_say --dry-run
npm run eu:depth-sync -- --priority --historical --dry-run
```

---

## Sync-diepte (P0.1)

Bounded multi-page sync — **geen** onbeperkte backfill, **geen** NL archive-workers.

| Tier | Bronnen | Interactive | Historical |
|------|---------|-------------|------------|
| **priority** | `have_your_say`, `eur_lex`, `cellar`, `ep_open_data`, `ep_legislative_observatory` | **15** | **20** |
| **standard** | `official_journal`, `commission_work_programme`, `delegated_acts_register` | **10** | **12** |
| **proxy** | `council_register`, `comitology_register` | **3** | **5** |

| Env | Default | Rol |
|-----|---------|-----|
| `EU_HISTORY_YEARS` | `2` | Lookback voor `{ historical: true }` |
| `EU_SYNC_INTERACTIVE_MAX_PAGES` | `15` | Ceiling voor routine sync |
| `EU_SYNC_HISTORICAL_MAX_PAGES` | `20` | Ceiling voor historische sync |
| `EU_SYNC_PROXY_MAX_PAGES` | `3` | Extra clamp voor proxy-tier |
| `EU_SYNC_HARD_MAX_PAGES` | `20` (max 40) | Absolute hard cap per request |

**Gedrag:**

- Incremental `{ since }` alleen → **1 pagina** (dagelijkse watermark).
- Cold / admin sync zonder `since` → tier-budget (priority 15).
- Historische sync → historical tier (priority 20).
- Explicit `maxPages` in API/script wint, maar blijft hard-capped.
- `page` = 1-based startpagina voor checkpoint-resume.
- Early-stop alleen bij **lege** pagina (niet bij korte gefilterde pagina’s).

**Depth script** (`npm run eu:depth-sync`): één bron tegelijk, optioneel `--resume` via `tmp/eu-depth-checkpoints.json` (lokaal, niet NL archive-checkpoints).

API: `POST /api/sources/sync` met `{ "sourceId": "have_your_say", "historical": true, "maxPages": 10, "page": 1 }`.

---

## Alle 10 bronnen — status juli 2026

| Bron | ID | Toegang | Betrouwbaarheid | Historiek |
|------|-----|---------|-----------------|-----------|
| Commission Work Programme | `commission_work_programme` | Cellar SPARQL (titel ‘work programme’) | medium | ~2020+ |
| Have Your Say | `have_your_say` | BRP API | high | ACTIVE + CLOSED bij historisch (~2015+) |
| EUR-Lex | `eur_lex` | Cellar SPARQL | high | Cellar ~2000+ |
| Cellar | `cellar` | Cellar SPARQL | high | Cellar ~2000+ |
| EP Legislative Observatory | `ep_legislative_observatory` | EP Open Data `/procedures` | medium | EP data ~1972+ (jaarfilter) |
| EP Open Data | `ep_open_data` | EP Open Data v2 (incl. `/parliamentary-questions`) | high | ~2000+ (jaarfilter) |
| Council Public Register | `council_register` | Cellar NOTE-proxy | **partial** | beperkt |
| Delegated Acts Register | `delegated_acts_register` | Cellar SPARQL (DELEG) | medium | ~2017+ (regdel) |
| Comitology Register | `comitology_register` | Cellar SPARQL (IMPL) | **partial** | beperkt |
| Publicatieblad | `official_journal` | Cellar SPARQL | partial | recent; SIG-filter actief |

**Hard limits:** Raad SPARQL (404) en consilium-register (403 bot-check) — geen directe bulk. Regdel/comitology-portals zonder open REST — proxy via Cellar.

**Proxy-policy (FASE E):** `council_register` en `comitology_register` zijn **geen** volledige primaire coverage. Admin toont `proxy / gedeeltelijk`; documenten krijgen `coverageScope: "proxy"` + `metadata_only`. Zwakke proxy-records zonder CELEX/COM/procedure worden bij ingestie afgewezen (`proxy_noise`).

---

## Identifier-koppeling (FASE E)

| Methode | Gedrag |
|---------|--------|
| Procedure-ID | `2022/0051(COD)` ↔ `2022/0051` (zelfde core); typed mismatch (COD vs INI) faalt |
| COM | `COM(2022) 71 final` ↔ `COM(2022) 71` |
| CELEX | case/whitespace-normaal |
| Cellar-titels | procedure-ID uit titel/samenvatting geëxtraheerd waar aanwezig |
| Dedup | CELEX → Cellar-UUID → COM → procedure-core; proxies lager geprioriteerd; identifiers gemerged |

Code: `src/lib/eu/identifiers.ts`, `dedup.ts`, `dossier-matching.ts`, `ingestion.ts`.

---

## Full-text EU extract (later)

Nog **niet** gebouwd. Voorbereiding:

- Cellar/EUR-Lex hebben al `metadata.pdfUrl` / `htmlUrl` waar beschikbaar
- EP Open Data heeft distribution-URLs
- Geen scraping van portals die een API/SPARQL hebben
- Wanneer wel: aparte extract-pipeline (vergelijkbaar met NL archive text extract), niet in sync-hotpath

---

## Historische sync

| Mechanisme | Beschrijving |
|------------|--------------|
| `EU_HISTORY_YEARS=5` | Admin-knop “Historische sync” gebruikt 5 jaar terug |
| POST `{ "sourceId": "all_eu", "historical": true }` | Zelfde via API (tier page budgets) |
| POST `{ "since": "2020-01-01" }` | Expliciete startdatum |
| POST `{ "maxPages": 10, "page": 3 }` | Bounded page window + checkpoint start |
| Hard cap | `EU_SYNC_HARD_MAX_PAGES` (default 20, max 40) |

Kwaliteitsfilters blijven actief: SIG-titels, UUID-only, geen identifier → reject. Historische Cellar-queries vereisen titel of CELEX.

---

## AI-tijdlijnen (dossiers)

- Endpoint: `POST /api/eu/timeline/enrich`
- Met `OPENAI_API_KEY` of `ANTHROPIC_API_KEY`: AI classificeert **bestaande** gekoppelde documenten (Nederlandse labels)
- Zonder key: rule-based fallback (`buildTimelineFromDocuments`)
- Elke gebeurtenis heeft `documentId` + `officialSourceUrl` — geen AI-gefabriceerde events

---

## Implementatiebestanden

- `src/lib/sources/eu-adapters.ts` — registry + multi-page sync
- `src/lib/eu/history-config.ts` — venster + tier page budgets
- `src/lib/sources/eu/ep-open-data.ts` — EP feeds incl. parlementaire vragen (written/oral)
- `scripts/run-eu-depth-sync.mts` — bounded depth canary / resume
- `scripts/test-eu-sync-depth.mts` — offline depth-config tests
- `scripts/test-ep-parliamentary-questions.mts` — offline PQ normalisatie
- `src/lib/eu/timeline-ai.ts` — grounded AI-tijdlijn
- `src/lib/sources/eu/*.ts` — per-bron adapters
- `src/app/api/eu/timeline/enrich/route.ts`

Zie ook: [`EU_SOURCE_QUALITY.md`](./EU_SOURCE_QUALITY.md)
