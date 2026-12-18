---
name: archive-outbox
description: Model-check (TLA+/TLC) the Beleidsmonitor archive extract outbox — enqueue, leased claim, extract, store, completeOutbox — for lost or stranded extraction work. Use before and after any change to src/lib/archive/jobs/extract-text.ts, the outbox functions in src/lib/archive/persist.ts (enqueueExtractText, claimExtractBatch, completeOutbox), persistDocumentsToSupabase in src/lib/supabase/sync-documents.ts, or the outbox SQL (bm_outbox_events, bm_enqueue_outbox, bm_claim_outbox_batch in supabase/migrations/009_outbox_integrity.sql).
---

# Archive outbox: no lost or stranded extraction work

**Properties.**
- `DoneImpliesStored` (every state): an extract event is `done` only if its text is stored in `bm_documents` or there was nothing to extract.
- `OthersNeverClaimed` (every state): outbox rows of another `event_type` are never `processing`.
- `AllSettle` (liveness): every extract event eventually ends `done` or `dead`; nothing stays `pending` or `processing` forever, also after a worker dies mid-batch.

**Harm when broken.** The outbox looks drained while documents have no full text, or rows sit in `processing` forever. Either way the archive reports coverage it does not have and nothing retries the work.

## Run

From the repo root (needs Java 11+ on PATH; the script downloads `tla2tools.jar` v1.8.0 into `tools/` once):

```
node .claude/skills/archive-outbox/run.mjs
```

It runs TLC on five scenarios in `model/` (each a few seconds), compares each result with the expected result, and reports whether the covered code changed since the sync commit. Exit 0 means every scenario matched its expectation. On a violation it writes the full trace to `model/<scenario>.out.txt`. Read every result, pass or violation, with the pstack `/statechart` skill: it turns a violation into its shortest path in plain words and draws the state chart of a passing run.

| Scenario | What may happen | Checks | Expected |
|---|---|---|---|
| `Baseline` | store always succeeds, no crashes, only `extract_text` rows | all three | pass |
| `PersistFails` | `persistDocumentsToSupabase` fails or partly fails | all three | pass |
| `OtherEventTypes` | a non-extract row (e.g. `reconcile`) is in the outbox | all three | pass |
| `WorkerCrash` | a worker dies mid-batch once; the next run starts fresh | all three | pass |
| `SlowWorkerLease` | a live worker's lease expires and another worker takes the row | safety only | pass |

The SQL side (dedupe, per-type claim, lease reclaim, migration cleanup) is checked against real Postgres by `npx tsx scripts/test-outbox-integrity.mts`. Run it together with this check.

Scope: 2 concurrent workers, 2 extract events (+1 other event in `OtherEventTypes`), `MaxAttempts = 2` (code: 5; the bound only shortens retry chains), at most one crash. Backoff timing (`available_at`) and lease duration are abstracted: a retried row is pending again, and a lease expires when no live worker holds the row (or at any time in `SlowWorkerLease`). Not modeled: what extraction fetches, the content of the text, enqueue (deduplicated in SQL, see the SQL test), and the search index. `AllSettle` assumes workers keep running (weak fairness). A pass covers this model at these bounds.

## What each scenario guards (proved by breaking the code)

Each was shown to fail on a scratch change at the fix commit, mirrored in the model:
- `PersistFails` → `DoneImpliesStored` fails if `completeOutbox(event.id, true)` runs right after extraction instead of in `storeExtractedTexts` after the store succeeded.
- `OtherEventTypes` → `OthersNeverClaimed` fails if `bm_claim_outbox_batch` drops its `event_type = claim_event_type` filter (the SQL test fails too).
- `WorkerCrash` → `AllSettle` fails if the claim only takes `pending` rows, with no lease reclaim of stale `processing` rows (the SQL test fails too).

Not guarded by a property: the `status = 'processing'` guard in `completeOutbox`. Without it a late worker can move a `done` row back to `pending`, which causes rework but no loss.

## When a change touches covered code

1. Run `run.mjs` and `scripts/test-outbox-integrity.mts`. If `run.mjs` reports drift ("Gedekte code is veranderd"), read the diff of the covered files since the sync commit.
2. Map each changed step to the action in `model/ExtractOutbox.tla` whose comment cites it (claim → `Claim`/`LeaseExpired`, extraction success → `ExtractOk`, permanent skip → `ExtractSkip`, `completeOutbox(id, false)` → `ExtractFail`/`Failed`, `storeExtractedTexts` → `Persist`, process death → `Crash`). Update the action so it does what the code now does, one database statement or in-process step per action. Keep names from the code.
3. Run again. A violation is either a real behavior change or a modeling error. Decide by replaying the trace against the code line by line: if every step is something the code can do, it is a bug in the code; report it with the trace in the code's words and do not weaken a property or drop a scenario to make it pass. If a step is impossible in the code, fix the model.
4. Only after you confirmed that the model describes the code at the new commit, set `SYNC_COMMIT` in `run.mjs` and the commit below to that commit.

## Coverage record

- Sync commit: see `SYNC_COMMIT` in `run.mjs` (kept identical).
- `src/lib/archive/jobs/extract-text.ts`: `processExtractOutbox`, `storeExtractedTexts`.
- `src/lib/archive/persist.ts`: `claimExtractBatch`, `completeOutbox`, `OUTBOX_LEASE_SECONDS`.
- `src/lib/supabase/sync-documents.ts`: `persistDocumentsToSupabase` (only its ok/failed result; rows may be stored even when it reports failure).
- `supabase/migrations/009_outbox_integrity.sql`: `bm_claim_outbox_batch` (atomic leased claim per event type, `FOR UPDATE SKIP LOCKED`).
