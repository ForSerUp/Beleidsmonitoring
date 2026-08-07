# Fase B — 2-jaar kernbronnen (operatie)

> **PAUSED 2026-08-06 avond** — full 2y handoff: zie [`FULL_2Y_RESUME.md`](./FULL_2Y_RESUME.md) (TK PASS MET VOORWAARDEN; OEP INCOMPLETE / statement_timeout).

Tracks A/C/E leverden extract-kwaliteit, NL-identifiers en FTS-fix. Dit runbook is de **operatie-integratie**: migraties → canary → extract drain → full 2y.

---

## Actuele status (snapshot)

| Veld | Waarde |
|------|--------|
| **Datum** | 2026-08-06 (PAUSED — details in FULL_2Y_RESUME.md) |
| **Git commit** | `4a8048a` (`master`, dirty working tree — niet gecommit) |
| **Migraties 007 + 008** | **LIVE** (PGRST203 opgelost; NL-identifier indexes valid/ready) |
| **Canaries TK / OEP / BWB** | **OK** (BWB dedupe-fix done; dual-write actief) |
| **Docs / versions / ids** | ~144 311 docs · ~4 351 versions · ~9 174 identifiers (pre-full-2y) |
| **Outbox** | ~245 k pending · ~44 processing (pre-full-2y) |
| **Full 2y readiness** | **CONDITIONAL GO** (bounded slices + extract-drain tussen windows) |
| **Full 2y uitvoering** | **PAUSED** 2026-08-06 avond — zie [`FULL_2Y_RESUME.md`](./FULL_2Y_RESUME.md) |
| **Voortgang bij pauze** | TK **PASS MET VOORWAARDEN**; OEP **INCOMPLETE** (2024-08 `hasMore`, statement_timeout) |
| **Fase D readiness** | **CONDITIONAL** (kernpad OK; geen ORI/lokale adapters in deze orchestrator) |
| **Fase F readiness** | **NO-GO** (niet starten) |

**Niet opnieuw doen:** migraties 007/008 opnieuw toepassen; Fase D/F starten; checkpoints wissen.

**Venster full 2y:** `2024-08-05` → `2026-08-05`.

### Guardrails (initiële settings)

| Setting | Waarde |
|---------|--------|
| Bronnen parallel | **1** (TK → OEP → BWB) |
| Concurrency | **1** |
| `maxBatches` | **15** |
| `pageBudget` | **5** |
| Slice-patroon | backfill → baseline/health → extract-drain → baseline/health → next |
| Extract drain | `--extractLimit=100 --loops=200 --sleepMs=2000` (omlaag bij rate limits) |

### Stopdrempels (pauzeer + rapporteer)

| Signaal | Drempel |
|---------|---------|
| Health / FTS / PGRST203 | elke fail → **STOP** |
| Checkpoint gaps / corruptie | aantoonbaar → **STOP** |
| Write / persist fails | structureel → **STOP** |
| ID collisions / dupes op re-run | → **STOP** |
| Dead-rate (extract) | **> 20%** van processed in slice → **STOP** |
| Stuck processing | stijgend t.o.v. pre-baseline zonder claim-progress → **PAUSE** |
| Pending outbox | start ~245k; pauzeer als **pending > start × 1.25** (~306k) **zonder** tussentijdse drain, of als pending **blijft stijgen** na drain-slice |
| API errors | structurele 4xx/5xx → **STOP** |
| Empty for filled periods | onverwachte 0-import op bekende volle maanden → **PAUSE** |

Alleen verder naar volgende bron bij **PASS** of **PASS MET VOORWAARDEN** (onderbouwd).

---

## Migraties (volgorde) — toegepast

| # | Bestand | Doel | Status |
|---|---------|------|--------|
| **007** | `supabase/migrations/007_fix_fts_archive_overloads.sql` | Lost **PGRST203** op (`bm_search_documents_archive` overloads) | **LIVE** |
| **008** | `supabase/migrations/008_nl_identifier_indexes.sql` | Indexes op `bm_document_identifiers` | **LIVE** |

> Track C heette eerst ook `007_…`; hernummerd naar **008**. FTS-fix blijft **007**.

### Apply (alleen als opnieuw nodig — nu niet)

1. Open project → SQL Editor.
2. Plak en run **eerst** `007_fix_fts_archive_overloads.sql` volledig.
3. Plak en run daarna `008_nl_identifier_indexes.sql`.
4. Verifieer:

```powershell
npm run test:archive-health
npm run archive:baseline
```

Health moet FTS/search zonder PGRST203 rapporteren. Baseline schrijft een JSON-snapshot naar stdout.

### Live probe

```powershell
npx tsx scripts/probe-fts-overload.mts
# exit 0 → search overload is opgelost
# exit 2 + migration007Needed:true → SQL Editor: run 007
```

> **Momentopname (agent-run eerder 2026-08-05, vóór apply):** PGRST203 stond nog open (`searchStatus` 300). Dat is **historisch** — sinds apply is dit opgelost. Niet opnieuw als open blocker behandelen.

---

## Voorwaarden (.env / .env.local)

```
ARCHIVE_PIPELINE_ENABLED=true
SOURCE_TWEEDE_KAMER_BACKFILL_ENABLED=true
SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_ENABLED=true
SOURCE_BWB_BACKFILL_ENABLED=true
# optioneel venster-defaults:
SOURCE_TWEEDE_KAMER_BACKFILL_FROM=2024-08-05
SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_FROM=2024-08-05
SOURCE_BWB_BACKFILL_FROM=2024-08-05
```

Plus `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.

## Persist / identifiers (code)

Na succesvolle `persistDocumentsToSupabase` schrijft de archive runner best-effort:

1. actieve rij in `bm_document_versions` (ordinal 1, idempotent)
2. `persistDocumentIdentifiers` met `extractNlIdentifiers(...)`

Falen hier logt een warning en stopt de backfill **niet**.

## Canary-volgorde (verplicht vóór full 2y) — DONE

`--canary` = laatste **90 dagen**, defaults `pageBudget=2`, `maxBatches=3` (override met flags).

```powershell
# 0) Baseline vóór
npm run archive:baseline > polpo-baseline-before-canary.json

# 1) Tweede Kamer canary
npx tsx scripts/run-2year-backfill.mts --source=tweede_kamer --canary

# 2) Korte extract drain
npm run archive:worker -- --extractLimit=50 --loops=20 --sleepMs=1500

# 3) OEP canary
npx tsx scripts/run-2year-backfill.mts --source=officiele_bekendmakingen --canary

# 4) Extract drain opnieuw
npm run archive:worker -- --extractLimit=50 --loops=20 --sleepMs=1500

# 5) BWB canary
npx tsx scripts/run-2year-backfill.mts --source=bwb --canary

# 6) Extract drain + baseline na
npm run archive:worker -- --extractLimit=50 --loops=20 --sleepMs=1500
npm run archive:baseline > polpo-baseline-after-canary.json
npm run test:archive-health
```

Eén falende bron: loggen, doorgaan met volgende bron. Checkpoints zijn per `(source_id, stream_key)` — geen gedeelde cursor.

> **Momentopname canary-uitslag (2026-08-05):** TK OK (~1859 imports); OEP OK (+~1449 docs); BWB eerste run faalde op duplicate upsert → fixed via dedupe in `persistDocumentsToSupabase`, retry OK; extract drain sample 0 dead; identifiers dual-write OK.

## Full 2-jaar backfill (CONDITIONAL GO)

Venster: `2024-08-05` → `2026-08-05`. **Eén bron tegelijk**, bounded batches, hervatten bij incomplete windows.

```powershell
# Pre-baseline
npm run archive:baseline | Out-File -Encoding utf8 polpo-baseline-pre-full-2y.json

# TK
npx tsx scripts/run-2year-backfill.mts --source=tweede_kamer --from=2024-08-05 --to=2026-08-05 --maxBatches=15 --pageBudget=5
# herhaal tot geen "incomplete" meer; na elke slice: baseline + health + drain

npm run archive:baseline
npm run test:archive-health
npm run archive:worker -- --extractLimit=100 --loops=200 --sleepMs=2000

# OEP (alleen na TK PASS / PASS MET VOORWAARDEN)
npx tsx scripts/run-2year-backfill.mts --source=officiele_bekendmakingen --from=2024-08-05 --to=2026-08-05 --maxBatches=15 --pageBudget=5

# BWB (alleen na OEP PASS / PASS MET VOORWAARDEN)
npx tsx scripts/run-2year-backfill.mts --source=bwb --from=2024-08-05 --to=2026-08-05 --maxBatches=15 --pageBudget=5

# Post-baseline
npm run archive:baseline | Out-File -Encoding utf8 polpo-baseline-post-full-2y.json
```

### Slice-patroon

1. Bounded backfill-run (maxBatches=15, pageBudget=5)
2. Baseline + health
3. Extract-drain (begrensd)
4. Baseline + health
5. Volgende incomplete window / volgende bron

### Processing (~45) — read-only beleid

Classificeer actief / mogelijk stuck / definitief stuck. **Geen brede reclaim.** Alleen pauzeren + kleine herstel-SQL voorstel als aantoonbaar blokkerend.

> **Momentopname pre-full-2y (2026-08-05 ~13:10Z):** processing=45 · pending=245290 · dead=0 · done=6232.  
> Classificatie (`updated_at` age): **41 definitief_stuck** (>60m) · **3 mogelijk_stuck** (15–60m) · **1 active** (<15m). Alle `extract_text`, attempts=0, geen `last_error`.  
> Claim-RPC pakt alleen `pending` → stuck processing **blokkeert de drain-queue niet**. Geen reclaim uitgevoerd.  
> Optioneel klein herstel (alleen na operator-GO, niet breed):

```sql
-- Alleen events die >60m in processing hangen (niet blind alle processing)
UPDATE bm_outbox_events
SET status = 'pending',
    available_at = now(),
    updated_at = now(),
    last_error = coalesce(last_error, 'reclaim_stuck_processing')
WHERE status = 'processing'
  AND updated_at < now() - interval '60 minutes';
```

## Extract drain van ~245k pending outbox

Rough math (afhankelijk van extract latency / rate limits):

| Worker-instelling | Events / uur (orde) | ETA 245k |
|-------------------|---------------------|----------|
| 50/loop × 20 loops, sleep 2s, ~1–3s/extract | ~2–8k/uur | **1–5 dagen** wall-clock |
| 100/loop, continueus, gunstige bronnen | ~5–15k/uur | **~1–2 dagen** |

Aanbevolen operatie:

1. Draai **één** dedicated extract worker (met `bm_claim_outbox_batch` mag je parallel, maar start met 1).
2. Monitor pending via `npm run archive:baseline`.
3. Dead-letter (`status=dead`, attempts≥5): inspecteer `last_error`; requeue alleen na fix (niet blind).
4. Stop worker netjes (Ctrl+C); data en pending blijven staan.

**Niet** tegelijkertijd full 2y + agressieve extract op dezelfde machine als rate limits (KOOP/TK) gaan knijpen — wissel: backfill-slice → drain-slice.

## Verificatie-checklist

```powershell
npx tsc --noEmit
npm run test:nl-dedup
npm run test:expand-fts
npm run test:archive-recall
npm run test:nl-search
npm run test:archive-health
npm run archive:baseline
```

## Go / no-go voor full 2y

**CONDITIONAL GO** (huidige stand) als:

- Migratie 007 + 008 live; search/health zonder PGRST203 ✅
- Canary TK + OEP + BWB elk ≥1 succesvolle batch ✅
- Extract worker verwerkt canary-queued events zonder massale `dead` ✅
- Baseline: docs niet gedaald; pending extract daalt of is verklaarbaar gestegen door nieuwe queue
- `test:nl-dedup` groen
- Operatie houdt stopdrempels + 1-bron / bounded slices aan

**NO-GO** als:

- PGRST203 weer live
- Canary/full structureel 4xx/5xx of checkpoint-corruptie
- Extract dead-rate hoog (>~20% van processed in slice)
- Persist naar `bm_documents` faalt in runner
- Pending explodeert boven drempel zonder drain

> **Momentopname (agent-run eerder 2026-08-05, vóór 007 apply):** Full 2y was toen **NO-GO tot 007 applied**. Dat is **historisch** — huidige stand is **CONDITIONAL GO**.

## Fase D / F klaarheid

| Fase | Besluit | Toelichting |
|------|---------|-------------|
| **B (full 2y)** | **CONDITIONAL GO** | Bounded slices + drain; geen D/F starten tijdens B |
| **D** | **CONDITIONAL** | Kernbronnen + dual-write OK; ORI/lokale adapters niet in deze orchestrator |
| **F** | **NO-GO** | Niet starten |

Fase B raakt **geen** ORI/lokale adapters en geen EU full-text. Full 2y mag parallel starten met D **alleen** na expliciete operator-GO; standaard: **D niet starten** tot B-slices stabiel zijn.
