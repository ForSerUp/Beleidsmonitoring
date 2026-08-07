# Europese databronnen — implementatiestatus

**Versie:** 2026-08-07 (FASE E harden + bronfix)  
**Doel:** Live EU-documenten uit officiële machine-readable bronnen.

## Snel starten

1. `npm run dev` met `NEXT_PUBLIC_DEMO_MODE=false`
2. **`/admin/sources`** → tab **Europese Unie** → **Alle EU-bronnen sync**
3. **`/monitoring/eu`** — documenten verschijnen na sync

Optioneel historisch: stel `EU_HISTORY_YEARS=5` in `.env` en klik **Historische sync** (max 5 pagina’s/bron).

**Verify (2026-08-07):** `npm run test:eu-identifiers`; `npm run probe:eu-sources -- priority` (read-only, geen DB-writes).

---

## Alle 10 bronnen — status juli 2026

| Bron | ID | Toegang | Betrouwbaarheid | Historiek |
|------|-----|---------|-----------------|-----------|
| Commission Work Programme | `commission_work_programme` | Cellar SPARQL (titel ‘work programme’) | medium | ~2020+ |
| Have Your Say | `have_your_say` | BRP API | high | ACTIVE + CLOSED bij historisch (~2015+) |
| EUR-Lex | `eur_lex` | Cellar SPARQL | high | Cellar ~2000+ |
| Cellar | `cellar` | Cellar SPARQL | high | Cellar ~2000+ |
| EP Legislative Observatory | `ep_legislative_observatory` | EP Open Data `/procedures` | medium | EP data ~1972+ (jaarfilter) |
| EP Open Data | `ep_open_data` | EP Open Data v2 | high | ~2000+ (jaarfilter) |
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
| POST `{ "sourceId": "all_eu", "historical": true }` | Zelfde via API |
| POST `{ "since": "2020-01-01" }` | Expliciete startdatum |
| `maxPages` | Max 5 pagina’s per bron (veiligheidscap) |

Kwaliteitsfilters blijven actief: SIG-titels, UUID-only, geen identifier → reject. Historische Cellar-queries vereisen titel of CELEX.

---

## AI-tijdlijnen (dossiers)

- Endpoint: `POST /api/eu/timeline/enrich`
- Met `OPENAI_API_KEY` of `ANTHROPIC_API_KEY`: AI classificeert **bestaande** gekoppelde documenten (Nederlandse labels)
- Zonder key: rule-based fallback (`buildTimelineFromDocuments`)
- Elke gebeurtenis heeft `documentId` + `officialSourceUrl` — geen AI-gefabriceerde events

---

## Implementatiebestanden

- `src/lib/sources/eu-adapters.ts` — registry + sync
- `src/lib/eu/history-config.ts` — historisch venster
- `src/lib/eu/timeline-ai.ts` — grounded AI-tijdlijn
- `src/lib/sources/eu/*.ts` — per-bron adapters
- `src/app/api/eu/timeline/enrich/route.ts`

Zie ook: [`EU_SOURCE_QUALITY.md`](./EU_SOURCE_QUALITY.md)
