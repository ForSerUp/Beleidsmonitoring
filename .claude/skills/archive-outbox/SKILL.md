---
name: archive-outbox
description: Model-check (TLA+/TLC) the Beleidsmonitor archive extract outbox — claim, extract, completeOutbox, persist — for silent loss of extracted text. Use before and after any change to src/lib/archive/jobs/extract-text.ts, completeOutbox/claimOutboxBatch/enqueueOutbox in src/lib/archive/persist.ts, persistDocumentsToSupabase in src/lib/supabase/sync-documents.ts, or the outbox SQL (bm_outbox_events, bm_claim_outbox_batch).
---

# Archive outbox: no silent loss

**Property (NoSilentLoss).** Whenever no extract worker is mid-batch, every outbox event marked `done` either had nothing to extract or has its text stored in `bm_documents`, and no event is left in `processing`.

**Harm when broken.** The outbox looks drained while documents have no full text, and nothing ever retries them. The archive reports coverage it does not have.

## Run

From the repo root (needs Java 11+ on PATH; the script downloads `tla2tools.jar` v1.8.0 into `tools/` once):

```
node .claude/skills/archive-outbox/run.mjs
```

It runs TLC on four scenarios in `model/` (each well under a minute), compares each result with the expected result, and reports whether the covered code changed since the sync commit. Exit 0 means every scenario matched its expectation. On every violation it writes the full trace to `model/<scenario>.out.txt`. Read every result, pass or violation, with the pstack `/statechart` skill: it turns a violation into its shortest path in plain words and draws the state chart of a passing run.

| Scenario | What may happen | Expected now |
|---|---|---|
| `Baseline` | persist always succeeds, no crashes, only `extract_text` rows | pass |
| `PersistFails` | `persistDocumentsToSupabase` returns `ok:false` for some chunk | violation (F1) |
| `OtherEventTypes` | a non-extract row (e.g. `reconcile`) is pending | violation (F2) |
| `WorkerCrash` | the worker process dies mid-batch | violation (F3) |

Scope: 2 concurrent workers, 3 extract events (+1 other event in `OtherEventTypes`), `MaxAttempts = 2` (code: 5; the bound only shortens retry chains). Backoff timing (`available_at`) is abstracted away: a retried row is simply pending again. Not modeled: what the extraction fetches, the content of the text, enqueueing (`enqueueOutbox` has no dedupe, so duplicates exist, but duplicates do not cause loss), and the search index. A pass covers this model at these bounds, nothing more.

## Known findings (current code, sync commit below)

- **F1 — done before stored.** `extract-text.ts:143` calls `completeOutbox(event.id, true)` as soon as text is extracted; `persistDocumentsToSupabase(enrichedBatch)` runs later (line 169) and its `ok:false` result is ignored. Trace: worker claims e1 → extracts text, e1 = `done` → persist fails (statement timeout) → e1 stays `done` without text, never retried.
- **F2 — other event types stranded.** `bm_claim_outbox_batch` claims pending rows of every type, but `processExtractOutbox` keeps only `extract_text` (line 122) and never touches the rest. Trace: worker claims r1 (`reconcile`, e.g. from `enqueueBackfillRun`) → r1 = `processing` → dropped from the loop → stays `processing` forever. `processExtractOutbox` is the only caller of the claim.
- **F3 — no recovery after a crash.** Claimed rows become `processing`; only `pending` rows are ever claimed again and no code resets stale `processing` rows. Trace: worker claims e2 → process dies (Vercel `maxDuration`, kill, deploy) → e2 stays `processing` forever.

These are findings, not modeling errors: each trace maps to the line references above. Do not weaken `NoSilentLoss` or remove a scenario to make one pass. When a fix lands, its scenario should start passing; then flip its entry in `EXPECTED` in `run.mjs` and in the table, and delete the finding here.

## When a change touches covered code

1. Run `run.mjs`. If it reports drift ("Gedekte code is veranderd"), read the diff of the covered files since the sync commit.
2. Map each changed step to the action in `model/ExtractOutbox.tla` whose comment cites it (claim → `Claim`, the `event_type` filter → `DropOther`, success → `ExtractOk`, permanent skip → `ExtractSkip`, `completeOutbox(id, false)` → `ExtractFail`, `persistDocumentsToSupabase` → `Persist`). Update the action so it does what the code now does, one database statement or in-process step per action. Keep names from the code.
3. Run again. A new violation in `Baseline`, or a known finding's scenario changing outcome, is either a real behavior change or a modeling error. Decide by replaying the trace against the code line by line: if every step is something the code can do, it is a bug in the code; report it with the trace in the code's words. If a step is impossible in the code, fix the model.
4. Only after you confirmed that the model describes the code at the new commit, set `SYNC_COMMIT` in `run.mjs` and the commit below to that commit, and update the line references in the comments and findings.

## Coverage record

- Sync commit: `c9d8439cf59d6e2817a63902ec77e095d1695ff8`
- `src/lib/archive/jobs/extract-text.ts`: `processExtractOutbox` (claim, filter, per-event outcome, persist call).
- `src/lib/archive/persist.ts`: `claimOutboxBatch` (RPC path; the non-RPC fallback is single-worker only and not modeled), `completeOutbox`.
- `src/lib/supabase/sync-documents.ts`: `persistDocumentsToSupabase` (only its success/failure result; chunking modeled as "any subset stored").
- `supabase/migrations/006_outbox_claim_and_fts_body.sql`: `bm_claim_outbox_batch` (atomic claim, `FOR UPDATE SKIP LOCKED`).
