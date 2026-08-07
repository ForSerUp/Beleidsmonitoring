# EU-databronnen — kwaliteit, samenhang en historische dekking

**Datum:** 2026-08-07 (FASE E harden + bronfix)  
**Scope:** Inspectie van live EU-adapters + kritische fit-beslissing + selectieve verbeteringen.

---

## Samenvatting

De app heeft **4 live EU-bronnen** (Have Your Say, EUR-Lex, Cellar, Publicatieblad) en **6 placeholders**. Sync haalt recente documenten op via open API’s, maar **dossiers en tijdlijnen waren tot nu toe vrijwel leeg in live-modus** — alleen demo-seed had rijke dossiers. De grootste kwaliteitsproblemen komen van:

1. **Publicatieblad (OJ)** — titels zijn interne `L_…_SIG` / `C_…_SIG` codes, geen CELEX, geen leesbare titel.
2. **Overlap EUR-Lex ↔ Cellar** — dezelfde werken dubbel (zelfde Cellar-work, soms zonder CELEX in de standaardquery).
3. **Ontbrekende CELEX in recente sync** — veel recente Cellar-records hebben wél titel maar **geen** `resource_legal_id_celex` in SPARQL (optioneel veld leeg).
4. **Geen procedure-koppeling** — `procedureId` wordt niet gevuld bij sync; SPARQL `work_part_of_procedure` werkt niet betrouwbaar met huidige query.
5. **HYS keyword-zoek** — `searchInitiatives?keyword=…` lijkt genegeerd; alleen paginering op status werkt.

**Conclusie:** Kwaliteit > volume. Selectieve ingestie, dedup en dossierkoppeling op CELEX/COM zijn nodig vóór historische bulk-import.

---

## Live vs placeholder

| Status | Bron | ID |
|--------|------|-----|
| **Live** | Have Your Say | `have_your_say` |
| **Live** | EUR-Lex (via Cellar SPARQL) | `eur_lex` |
| **Live** | Cellar (Publications Office) | `cellar` |
| **Live** | Publicatieblad (via Cellar SPARQL) | `official_journal` |
| **Live** | Commission Work Programme | `commission_work_programme` |
| **Live** | EP Legislative Observatory | `ep_legislative_observatory` |
| **Live** | EP Open Data | `ep_open_data` |
| **Live (proxy / partial)** | Council Public Register | `council_register` |
| **Live** | Delegated Acts Register | `delegated_acts_register` |
| **Live (proxy / partial)** | Comitology Register | `comitology_register` |

> Proxy-bronnen mogen nooit als volledige register-dekking worden gepresenteerd. Zie `EU_SOURCES.md` § Proxy-policy.

---

## Historische dekking (bijgewerkt)

| Bron | Betrouwbaar vanaf | Historische sync | Opmerking |
|------|-------------------|------------------|-----------|
| Have Your Say | ~2015 | Ja (`CLOSED` + paginering) | Geen procedure-ID |
| EUR-Lex / Cellar | ~2000 | Ja (`EU_HISTORY_YEARS` / `since`) | CELEX soms null bij recent |
| EP Open Data / OEIL | ~2000 | Ja (jaarfilter) | Procedure-metadata |
| CWP | ~2020 | Ja (titel-filter) | Geen dedicated CWP type in Cellar |
| Delegated acts | ~2017 | Ja (Cellar DELEG) | Regdel geen bulk-API |
| Comitology | Beperkt | Ja (Cellar IMPL proxy) | Portaal geen bulk-API |
| Council register | Beperkt | Ja (NOTE-proxy) | Officieel register geblokkeerd |
| Publicatieblad | Recent | Ja | SIG-only reject |

---

## AI-tijdlijnen

- **Met API-key:** AI classificeert gekoppelde documenten → Nederlandse beschrijvingen, chronologisch
- **Zonder key:** rule-based mapping (documenttype → fase)
- **Grounding:** elk event = 1 bestaand document met `officialSourceUrl`
- Env: `OPENAI_API_KEY` of `ANTHROPIC_API_KEY` (server-only)

---

## Bewust overgeslagen (vorige spec) — nu deels opgelost

| Onderdeel | Status |
|-----------|--------|
| 6 placeholder-bronnen | **Opgelost** — 10 adapters live (2 partial) |
| Historische bulk-import | **Opgelost** — capped historical sync |
| AI-tijdlijn | **Opgelost** — grounded enrich API |
| Full HTML scraping | Nog steeds vermeden |
| Admin rejection UI | Lean samenvatting blijft |

---

## Geïmplementeerde code-wijzigingen (2026-07-29 uitbreiding)

| Bestand | Wijziging |
|---------|-----------|
| `src/lib/eu/history-config.ts` | `EU_HISTORY_YEARS`, dateFrom resolver, page caps |
| `src/lib/sources/eu/*.ts` | 6 nieuwe adapters + EP Open Data client |
| `src/lib/sources/eu-adapters.ts` | Alle 10 bronnen in sync |
| `src/lib/eu/timeline-ai.ts` | Grounded AI-tijdlijn + fallback |
| `src/app/api/eu/timeline/enrich/route.ts` | Server-side timeline enrich |
| `src/app/admin/sources/page.tsx` | Historische sync + reliability badges |
| `docs/EU_SOURCES.md` | Volledige bronmatrix |

---

## Wat wordt opgehaald (types, limieten, datumbereik)

| Bron | Documenttypes | Limiet per sync | Datumbereik default | Opmerking |
|------|---------------|-----------------|---------------------|-----------|
| Have Your Say | consultatie, call for evidence, impact assessment, COM | 50 | Geen datumbereik; alleen `ACTIVE` | Goede titels NL/EN, HYS-ID + Ares-referentie |
| EUR-Lex | PROP_DEC/REG/DIR, COM, SWD, JOIN | **40** (was 50) | **90 dagen** terug | Titels OK; CELEX vaak **null** bij nieuwste stukken |
| Cellar | bovenstaande + DIR/REG/DEC/CONS_TEXT | **35** | 90 dagen | Consolidated texts; soms UUID als titel; overlap met EUR-Lex |
| Publicatieblad | SIGN_OJ_ATC, OJ, OJ_L, OJ_C | **15** (was 50) | 90 dagen | **~100% SIG-titels** in steekproef — laag dossier-waarde |

**Volume per volledige sync:** max ~140 Cellar/HYS-documenten (na filters lager).

---

## Opgeslagen identifiers (Document)

| Veld | Have Your Say | EUR-Lex / Cellar | OJ |
|------|---------------|------------------|-----|
| `externalId` | HYS numeriek ID | CELEX of Cellar-UUID | SIG / UUID |
| `celexNumber` | — | vaak null (recent) | vrijwel altijd null |
| `cellarUuid` | — | ja (uit work URI) | ja |
| `comNumber` | — | afgeleid van CELEX indien aanwezig | — |
| `procedureId` | — | **niet gevuld** | — |
| `dossierId` | na sync: auto bij COM+CELEX | idem | zelden |
| `metadata.reference` | Ares-ref | `cellarWorkUri`, `resourceType` | idem |

Dossiers (`LegislativeDossier`) in live-modus: **automatisch aangemaakt** bij sync voor Commissievoorstellen **met CELEX**; demo-seed bevat 10 handmatige dossiers met procedure-ID’s.

---

## Dossierrelaties (vóór / na deze wijziging)

| Mechanisme | Status |
|------------|--------|
| `dossierId` op document | **Nieuw:** auto-link bij CELEX/COM/procedure match (confidence ≥ 0,9) |
| `dossier-matching.ts` | Bestond als scaffold; nu wired in sync |
| Dossier aanmaken uit COM-voorstel | **Nieuw:** `createDossierFromComProposal` |
| Tijdlijn | Rule-based + optionele AI-enrich (`/api/eu/timeline/enrich`) — grounded op documentId |
| Handmatige review-queue | Pending links in memory (`getPendingDossierLinks`) — **geen UI** |
| EP/Council/DA/IA fases | **Deels** — EP Open Data + Cellar DELEG/IMPL/NOTE adapters live |

---

## Historische dekking

| Bron | Vroegste record (steekproef) | Betrouwbare dekking vanaf | Volledige tekst | Alleen metadata mogelijk | Dossierrelaties | Geschikt voor historische import |
|------|------------------------------|---------------------------|-----------------|--------------------------|-----------------|----------------------------------|
| Have Your Say | API: alleen pagina’s actieve initiatieven getest | ~2015 (portal); sync pakt **alleen ACTIVE** | Nee (samenvatting/titel) | Ja | Zwak (geen procedure-ID) | **Beperkt** — CLOSED/PLANNED vereist extra status-filters + paginering |
| EUR-Lex / Cellar SPARQL | CELEX-lookup: COM AI Act **2021-04-21** | ~2000+ (Cellar); **sync default 90 dagen** | Nee in huidige adapter (titels + links) | Ja | **CELEX/COM** — procedure-SPARQL faalde in test | **Ja, selectief** via CELEX/procedure-queries — niet via huidige 90-dagen dump |
| Publicatieblad | SIG-records **2026-07-29** only in fenster | Alleen recente OJ-attesten | Nee | Ja (SIG-code) | **Zeer zwak** zonder CELEX | **Nee** in huidige vorm — te veel ruis |
| EP Observatory | — | — | — | — | — | **Nee** (geen bulk-API) |
| Council Register | — | — | — | — | — | **Nee** (API-sleutel) |
| Delegated / Comitology | — | — | — | — | — | **Nee** (nog niet gekoppeld) |

**Eerlijkheid:** één succesvolle CELEX-hit op 2021 bewijst **niet** volledige historische sync — alleen dat Cellar historische COM/OJ-metadata heeft als je CELEX kent.

---

## Herkomst duplicates / ruis / SIG-titels

| Symptoom | Oorzaak |
|----------|---------|
| `L_202690629_SIG` titels | `SIGN_OJ_ATC` werken in Cellar; `expression_title` = interne OJ-signatuur |
| Dubbele voorstellen EUR-Lex + Cellar | Zelfde Cellar-work, verschillende `source`-adapter |
| Titel = UUID | Consolidated text zonder NL/EN expression_title |
| `celex: null` bij voorstellen | CELEX nog niet gemapped in Cellar voor nieuwe works, of OPTIONAL leeg |
| HYS “keyword” treft alles | API lijkt keyword-parameter te negeren in test |

---

## Wat is nodig voor betrouwbare dossiers/tijdlijnen

1. **Selectieve ingestie** — SIG-only OJ, UUID-titels, geen identifier → reject *(geïmplementeerd)*  
2. **Dedup op CELEX/Cellar-UUID** *(geïmplementeerd)*  
3. **Dossier seeding vanuit COM + CELEX** *(geïmplementeerd)*  
4. **Procedure-ID via EP Observatory of EUR-Lex procedure-API** — nog open  
5. **OJ alleen importeren met CELEX + menselijke titel** — filter + lagere limiet *(geïmplementeerd)*  
6. **EP/Council/DA registers** — nodig voor triloog/stemming/fase-compleetheid  

---

## Bewust overgeslagen (mega-spec)

| Onderdeel | Reden |
|-----------|--------|
| Full HTML scraping | Geen stabiele bulk-API voor Raad/regdel/comitology — Cellar-proxy i.p.v. scraper |
| Onbeperkte historische import | Capped: max 5 pagina’s/bron, kwaliteitsfilters |
| AI-events zonder bron | AI mag alleen classificeren/labelen van bestaande documenten |
| Admin rejection UI | Lean samenvatting blijft |
| Demo-seed als default | Blijft uit |

---

## Geïmplementeerde code-wijzigingen (2026-08-07 bronfix)

| Bestand | Wijziging |
|---------|-----------|
| `src/lib/sources/eu/cellar-extended-sparql.ts` | DELEG: `REG_DEL`/`DIR_DEL`/`DEC_DEL` i.p.v. `CONTAINS("DELEG")`; comitology: expliciete `REG_IMPL`/`DEC_IMPL` codes |
| `src/lib/sources/eu/ep-open-data-client.ts` | OJ-citatie-filter; 429-retry; PQ work-types; exact NL/EN titles |
| `src/lib/sources/eu/ep-open-data.ts` | Feeds incl. `/parliamentary-questions` (written + oral) |
| `src/lib/sources/eu/cellar-sparql.ts` | Cellar procedure-extractie: geen bare `YYYY/NNNN` uit OJ-nummers; compacte SIG-titels |
| `src/lib/eu/ingestion.ts` | SIG-regex uitgebreid (`L_202690673SIG`); proxy_noise soepeler voor lange titels |
| `src/lib/eu/identifiers.ts` | CELEX rectificaties `32023R2782R(03)` herkennen |
| `src/lib/sources/eu/have-your-say.ts` | ACTIVE + CLOSED standaard; error status bij failures |
| `scripts/probe-eu-sources.mts` | Read-only bron-probe (geen DB-writes) |
| `scripts/test-eu-identifiers.mts` | Uitgebreide offline tests incl. proxy keep-cases |
| `scripts/test-ep-parliamentary-questions.mts` | Offline PQ normalisatie + ingest accept |
| `scripts/probe-ep-parliamentary-questions.mts` | Live PQ endpoint probe |
| `package.json` | `test:eu-identifiers`, `probe:eu-sources`, `test:ep-parliamentary-questions` |

**Verify:** `npm run test:eu-identifiers`; `npm run test:ep-parliamentary-questions`; `npm run probe:eu-sources -- ep_open_data`.

### Parlementaire vragen (P0.2)

| Item | Detail |
|------|--------|
| Endpoint | `GET /api/v2/parliamentary-questions?year=&work-type=QUESTION_WRITTEN\|QUESTION_ORAL` |
| Types | `written_question`, `oral_question` |
| ID | `E-10-2025-000001` / `O-…` → `epDocumentNumber` |
| Gap | `distribution/reds_*` PDF/DOCX bewust overgeslagen (500s); portal-URL blijft |

---

## Geïmplementeerde code-wijzigingen (2026-08-05 / 2026-07-29)

| Bestand | Wijziging |
|---------|-----------|
| `src/lib/eu/ingestion.ts` | Kwaliteitsfilters (SIG, UUID, geen identifier) |
| `src/lib/eu/dedup.ts` | Dedup CELEX/Cellar/HYS |
| `src/lib/eu/dossier-service.ts` | Auto-link + dossier uit COM |
| `src/lib/eu/timeline.ts` | Tijdlijn uit officiële documenten |
| `src/lib/eu/sync-stats.ts` | Lean ingestie-statistieken |
| `src/lib/sources/eu-adapters.ts` | Sync-pipeline met filter/dedup/link |
| `src/lib/sources/eu/cellar-adapters.ts` | Lagere limieten per bron |
| `src/lib/eu/history-config.ts` | Historisch venster (`EU_HISTORY_YEARS`, page caps) |
| `src/lib/sources/eu/*.ts` | 6 nieuwe EU-adapters (EP, CWP, Raad, DELEG, comitology) |
| `src/lib/eu/timeline-ai.ts` | Grounded AI-tijdlijn + rule-based fallback |
| `src/app/api/eu/timeline/enrich/route.ts` | Server-side timeline enrich |
| `src/app/admin/sources/page.tsx` | Historische sync + reliability badges |

---

## Hoe betere dossiers zien

1. `/admin/sources` → tab **Europese Unie** → **Alle EU-bronnen sync**  
2. Open `/monitoring/eu` — Commissievoorstellen **met CELEX** spawnen live dossiers  
3. Dossierpagina toont tijdlijn uit gekoppelde documenten (geen AI-events)  
4. Check ingestie-regel op admin-pagina: afgewezen / duplicaten / % gekoppeld  

Zie ook: [`EU_DOSSIER_POC.md`](./EU_DOSSIER_POC.md), [`EU_SOURCES.md`](./EU_SOURCES.md).
