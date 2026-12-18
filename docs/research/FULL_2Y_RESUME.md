---

## OEP PURGE — PAUSED (hervat maandag)

**Paused:** 2026-08-07 ~16:35 CEST (`2026-08-07T14:35:04Z`)  
**Scope:** alleen `officiele_bekendmakingen` — **geen BWB**, **geen OEP backfill** hervatten tot purge klaar is.  
**Processen:** alle `purge-oep-*` gestopt voor het weekend (niets laten doorlopen).

### Actief toen gepauzeerd

| Item | Waarde |
|------|--------|
| Script | `scripts/purge-oep-raw-shards.mts --shards=4 --batch=100` |
| Logfile | `polpo-oep-purge-shards.log` |
| Laatste logregel | `shard3: total=18000 last=100 batch=100 ms=37610` |
| Log mtime | 2026-08-07 16:29:30 CEST |

Eerdere stappen (historisch vandaag): `purge-oep-source` / `purge-oep-finish` (REST timeouts) → `purge-oep-rpc-loop` (docs klaar; raw deels) → shards voor resterende raw.

### Snapshot counts (live REST, pause)

| Tabel | Count | Notes |
|-------|------:|-------|
| `bm_documents` (source=OEP) | **0** | klaar |
| `bm_document_versions` | **0** | klaar |
| `bm_raw_records` | **336952** | nog te purgen (shards) |
| `bm_sync_runs` | **2095** | na raw=0 nog purgen |
| `bm_sync_checkpoints` | **0** | klaar |
| Sanity TK docs | 114018 | niet aanraken |
| Sanity BWB docs | 5648 | niet aanraken |

Snapshot JSON: `polpo-oep-purge-pause-snapshot.json`

### Wat al weg is

- OEP **documents** (~459k via rpc-loop; nu 0)
- OEP **versions** / provenance / raw_assets: 0
- OEP **checkpoints**: 0
- Raw: van ~462k → **336952** remaining (~125k raw al weg; shards-run logde ~81.5k deleted in deze sessie: shard0≈27500 + shard1/2/3≈18000 elk)

### Wat nog resteert

1. **`bm_raw_records` ≈ 336952** — hervat met shards
2. **`bm_sync_runs` = 2095** — pas na raw=0 (rpc-loop skipped docs automatisch)

### Resume maandag (exact)

```powershell
# 1) Raw verder (zelfde shards-commando; append aan bestaande log)
npx tsx scripts/purge-oep-raw-shards.mts --shards=4 --batch=100 2>&1 | Tee-Object -FilePath polpo-oep-purge-shards.log -Append

# 2) Als raw=0: sync_runs (+ eventuele raw-rest) afronden
npx tsx scripts/purge-oep-rpc-loop.mts 2>&1 | Tee-Object -FilePath polpo-oep-purge-rpc.log -Append
```

**Niet doen maandag bij hervatten purge:** OEP backfill (`run-2year-backfill`), BWB, parallel year tracks, checkpoint DELETE op andere sources.


# Full 2y backfill — IN PROGRESS (single OEP track)

**Status:** **IN PROGRESS** — 2026-08-07

**Venster full:** `2024-08-05` → `2026-08-05`

**Checkpoints:** `backfill-b2:from:to` (date-bounded); oude streams behouden — **niet wissen**

---

## Single OEP track (geen parallel year ownership)

| Track | Scope | Status | Log |
|-------|-------|--------|-----|
| **OEP** | één sweep `2024-08-05` → `2026-08-05` | **IN_PROGRESS** | `polpo-full-2y-oep-single.log` |

**Rules:** **max 1 OEP writer** over het hele venster. Geen parallelle 2024/2025/2026 year-tracks meer.

**Lesson learned:** parallel ownership per kalenderjaar (3 agents/processen) was experimenteel en veroorzaakte statement timeouts / DB pressure. Voortaan **één** writer; oude year-logs (`polpo-full-2y-oep-2024.log` / `-2025` / `-2026`) blijven als historisch.

---

## Samenvatting

| Bron | Uitslag |
|------|---------|
| **Tweede Kamer** | **PASS MET VOORWAARDEN** |
| **OEP** | single sweep `2024-08-05`→`2026-08-05` — zie progress hieronder |
| **BWB** | **niet starten** tot OEP **DONE** |
| **Fase D** | readiness na OEP+BWB; **niet starten** |

Migraties **007/008** LIVE — niet opnieuw. CE-expand pack behouden.

---

## Fixes (2026-08-07 — snelheid)

### Persist statement_timeout

Upsert chunk **40** + half-chunk retry → outbox batch 100 → dual-write concurrency 8 → canary pb5 PASS

**Root cause (57014):** timeout in `persistDocumentsToSupabase` → chunked upsert `bm_documents` (+ generated `search_vector`/GIN). Niet outbox/identifiers. Triggers: OEP ~86k/maand, `pageBudget=5` (500 docs/batch), groeiende catalogus. Stopdrempel in `run-2year-backfill.mts` bij `ok:false`. **Recovery:** `--pageBudget=2` (of 1); zie [Explain OEP stmt timeout](43871078-d706-4f06-97cc-a4afb59091d0).

### OEP dateTo

Unbounded `modified>=from` →1.5M hits; bounded month →86k. Adapter uses `dt.modified<=dateTo`; stream `backfill-b2:from:to`.

### Throughput

`pageBudget=2` preferred under load; `maxBatches=30` (or higher for single-month finish), chunked persist. Within the single track: **1 ingest process only**.

---

## OEP progress (single window `2024-08-05` → `2026-08-05`)

**Coverage rule:** do not mark OEP DONE until every month in scope shows `hasMore:false` in logs (for partial months at edges: from `2024-08-05` and through `2026-08-05`). After each `maxBatches` pass, resume the same full window (or drain incomplete months sequentially) until complete.

**Historical note:** earlier parallel year-tracks left many months incomplete / blocked by timeouts. Progress below is consolidated from those runs — useful for knowing where gaps remain; ownership is now one process.

### Incomplete / blocked months (from prior parallel runs)

| Period | Status | Notes |
|--------|--------|-------|
| 2024-01 | DONE (outside full window start; historical) | `hasMore:false` (~50k) |
| 2024-02 … 2024-07 | INCOMPLETE / PENDING | outside primary full window start; drain only if still needed for catalog |
| 2024-08 … 2024-12 | INCOMPLETE | maxBatches caps / mid-drain; was under OEP_2024 |
| 2025-01 … 2025-12 | INCOMPLETE | drain queue; Jan had stmt timeouts under parallel load |
| 2026-01 | BLOCKED / ERROR | 3x statement_timeout |
| 2026-02 | INCOMPLETE / ERROR | drain timeout + persist timeouts |
| 2026-03 … 2026-04 | INCOMPLETE | batch30 pb2 hasMore:true |
| 2026-05 | BLOCKED / ERROR | 3x statement_timeout |
| 2026-06 … 2026-08 | INCOMPLETE | batch30 pb2 hasMore:true |

**No 2026 month reached `hasMore:false` under parallel tracks.** Prefer cooler DB + single writer before hammering blocked months.

### Resume (single writer)

```powershell
npx tsx scripts/run-2year-backfill.mts --source=officiele_bekendmakingen --from=2024-08-05 --to=2026-08-05 --maxBatches=30 --pageBudget=2 2>&1 | Tee-Object -FilePath polpo-full-2y-oep-single.log -Append
```

On stmt timeout: retry same full window with `--pageBudget=1`, or temporarily drain one `--month=YYYY-MM` **only if no other OEP ingest is running**, then return to the full-window resume.

Optional month drain (still max 1 writer):

```powershell
npx tsx scripts/run-2year-backfill.mts --source=officiele_bekendmakingen --month=2025-01 --maxBatches=30 --pageBudget=2 2>&1 | Tee-Object -FilePath polpo-full-2y-oep-single.log -Append
```

---

## Older OEP logs (historical)

| Slice | Log | Resultaat |
|-------|-----|-----------|
| year 2024/2025/2026 | `polpo-full-2y-oep-2024.log` / `-2025` / `-2026` | parallel experiment — abandoned as model |
| 1 / 1b / 1c | slice1*.log | pre-fix / timeout / conservative |
| canary-pb5 | canary-pb5.log | PASS chunked persist |
| slice2 | slice2.log | STOPPED — unbounded |
| canary-bounded | canary-bounded.log | PASS dateTo |
| slice3 | slice3.log | Aug+Sep progress pre parallel split |

---

## Niet doen

Migraties redo — checkpoint DELETE — Fase D/F — **parallel year tracks / meerdere OEP writers** — BWB vóór OEP DONE

---

## TK appendix

25 maanden `hasMore:false` — PASS MET VOORWAARDEN.

---

## Operator note (2026-08-07 consolidate)

- Stopped parallel month drains: --month=2025-01 (npx ~5720) and --month=2024-08 (npx ~1536); also cleared a respawned 2025-01 tree.
- Started single writer → log polpo-full-2y-oep-single.log.
- First single-window attempt exited exit=2 on 2024-08 batch 1 (persistRawRecords statement timeout) — likely residual DB pressure after parallel writers. Restarted once after cool-down.

