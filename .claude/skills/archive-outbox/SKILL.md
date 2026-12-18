---
name: archive-outbox
description: Model-check (TLA+/TLC) the Beleidsmonitor archive extract outbox — leased claim, attempt counted at start, extract, store, complete, release — for lost or stranded extraction work. Use before and after any change to src/lib/archive/jobs/extract-text.ts, the outbox functions in src/lib/archive/persist.ts (enqueueExtractText, claimExtractBatch, startOutboxAttempt, completeOutbox, releaseOutbox), persistDocumentsToSupabase in src/lib/supabase/sync-documents.ts, or the outbox SQL in supabase/migrations/009_outbox_integrity.sql.
---

# Archive outbox: no lost or stranded extraction work

**Properties.**
- `DoneImpliesStored` (every state): an extract event is `done` only if its text is stored in `bm_documents` or there was nothing to extract.
- `OthersNeverClaimed` (every state): outbox rows of another `event_type` are never `processing`.
- `AllSettle` (liveness): every extract event eventually ends `done` or `dead`; nothing stays `pending` or `processing` forever, also when a document kills its worker every time it is extracted.

**Harm when broken.** The outbox looks drained while documents have no full text, or rows sit in `processing` forever. Either way the archive reports coverage it does not have and nothing retries the work.

## Run

From the repo root (needs Java 11+ on PATH; the script downloads `tla2tools.jar` v1.8.0 into `tools/` once):

```
node .claude/skills/archive-outbox/run.mjs
```

It runs TLC on five scenarios in `model/` (each a few seconds), compares each result with the expected result, and reports whether the covered code changed since the sync commit. Exit 0 means every scenario matched its expectation. On a violation it writes the full trace to `model/<scenario>.out.txt`. Read every result, pass or violation, with the pstack `/statechart` skill: it turns a violation into its shortest path in plain words and draws the state chart of a passing run.

| Scenario | What may happen | Checks | Expected |
|---|---|---|---|
| `Baseline` | store always succeeds, no kills, only `extract_text` rows | all three | pass |
| `PersistFails` | `persistDocumentsToSupabase` fails or partly fails | all three | pass |
| `OtherEventTypes` | a non-extract row (e.g. `reconcile`) is in the outbox | all three | pass |
| `WorkerCrash` | extracting a document kills the worker, any number of times; one other kill anywhere | all three | pass |
| `SlowWorkerLease` | a live worker's lease expires and another worker takes the row | safety only | pass |

The SQL side (dedupe of pending rows, per-type claim, lease reclaim, attempts counted at start, parking after the last attempt, release, migration cleanup and re-run) is checked against real Postgres by `npm run test:outbox-integrity`. Run it together with this check.

Scope: 2 concurrent workers, 2 extract events (+1 other event in `OtherEventTypes`), `MaxAttempts = 2` (code: `OUTBOX_MAX_ATTEMPTS = 5`; the bound only shortens retry chains). Backoff (`available_at`), the 30-minute lease, the claim order (fresh rows first) and the time budget (deadline) are abstracted: a retried row is pending again, a lease expires when no live worker holds the row (or at any time in `SlowWorkerLease`), and the time budget may hand back unstarted rows once a call started one. Not modeled: what extraction fetches, enqueue and re-fetches that overwrite `body_text` (`stored` never turns false here; the SQL test covers re-enqueue during processing), and the search index. `AllSettle` assumes workers keep being run (weak fairness on their steps). A pass covers this model at these bounds.

## What each scenario guards (proved by breaking the code)

Each was shown to fail on a scratch change at the fix commit, mirrored in the model:
- `PersistFails` → `DoneImpliesStored` fails if `completeOutbox(event.id, true)` runs before `persistDocumentsToSupabase([enriched])` reports ok.
- `OtherEventTypes` → `OthersNeverClaimed` fails if `bm_claim_outbox_batch` drops its `event_type = claim_event_type` filter (the SQL test fails too).
- `WorkerCrash` → `AllSettle` fails if the claim does not take back stale `processing` rows (no lease), and also if `bm_start_outbox_attempt` stops counting the attempt (a document that kills its worker then cycles forever). The SQL test fails on both.

Not guarded by a property: the `status = 'processing'` guards in `bm_complete_outbox` and `bm_release_outbox` (without them a late worker causes rework, not loss), and the time budget itself.

## When a change touches covered code

1. Run `run.mjs` and `npm run test:outbox-integrity`. If `run.mjs` reports drift ("Gedekte code is veranderd"), read the diff of the covered files since the sync commit.
2. Map each changed step to the action in `model/ExtractOutbox.tla` whose comment cites it (`bm_claim_outbox_batch` → `Claim`/`LeaseExpired`, `bm_start_outbox_attempt` → `Begin`, stored and done → `StoreOk`, store failed → `StoreFail`, permanent skip → `Skip`, other failure → `Fail`/`FailedStatus`, `bm_release_outbox` → `Release`, process death → `KillWhileExtracting`/`Crash`). Update the action so it does what the code now does, one database statement or in-process step per action. Keep names from the code.
3. Run again. A violation is either a real behavior change or a modeling error. Decide by replaying the trace against the code line by line: if every step is something the code can do, it is a bug in the code; report it with the trace in the code's words and do not weaken a property or drop a scenario to make it pass. If a step is impossible in the code, fix the model.
4. Only after you confirmed that the model describes the code at the new commit, set `SYNC_COMMIT` in `run.mjs` and the commit below to that commit.

## Coverage record

- Sync commit: see `SYNC_COMMIT` in `run.mjs` (kept identical).
- `src/lib/archive/jobs/extract-text.ts`: `processExtractOutbox`.
- `src/lib/archive/persist.ts`: `claimExtractBatch`, `startOutboxAttempt`, `completeOutbox`, `releaseOutbox`, `OUTBOX_LEASE_SECONDS`, `OUTBOX_MAX_ATTEMPTS`.
- `src/lib/supabase/sync-documents.ts`: `persistDocumentsToSupabase` (only its ok/failed result; rows may be stored even when it reports failure).
- `supabase/migrations/009_outbox_integrity.sql`: `bm_claim_outbox_batch`, `bm_start_outbox_attempt`, `bm_complete_outbox`, `bm_release_outbox`.
