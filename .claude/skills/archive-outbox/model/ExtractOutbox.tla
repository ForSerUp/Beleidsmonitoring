---------------------------- MODULE ExtractOutbox ----------------------------
(***************************************************************************)
(* Model of the archive extract worker: processExtractOutbox in            *)
(* src/lib/archive/jobs/extract-text.ts, the claim RPC                      *)
(* bm_claim_outbox_batch (supabase/migrations/006_outbox_claim_and_fts_body *)
(* .sql) and completeOutbox in src/lib/archive/persist.ts.                  *)
(*                                                                         *)
(* One worker = one call of processExtractOutbox (cron, /api/archive/jobs  *)
(* or scripts/run-archive-worker.mts). Every action below is one database   *)
(* statement or one in-process step of that function; see the line refs.   *)
(*                                                                         *)
(* Property NoSilentLoss: whenever no worker is mid-batch,                 *)
(*   - an event with status "done" either had nothing to extract           *)
(*     (permanent skip) or its text is stored in bm_documents, and         *)
(*   - no event is left in status "processing".                            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Workers,         \* concurrent processExtractOutbox calls
    ExtractEvents,   \* outbox rows with event_type = 'extract_text'
    OtherEvents,     \* outbox rows of another type ('reconcile', 'index_fts', ...)
    MaxAttempts,     \* completeOutbox marks 'dead' at attempts >= this (persist.ts: 5)
    PersistCanFail,  \* persistDocumentsToSupabase may return ok:false (e.g. 57014 timeout)
    CanCrash         \* the worker process may die mid-batch (maxDuration, kill, deploy)

Events == ExtractEvents \cup OtherEvents

VARIABLES
    status,    \* bm_outbox_events.status
    attempts,  \* bm_outbox_events.attempts
    outcome,   \* what enrichDocumentForArchive produced: "none" | "ok" | "skip"
    stored,    \* extracted text present in bm_documents (body_text)
    pc,        \* worker phase: "idle" | "loop" | "persist" | "crashed"
    batch,     \* claimed events the worker has not handled yet
    buf        \* enrichedBatch: documents waiting for persistDocumentsToSupabase

vars == <<status, attempts, outcome, stored, pc, batch, buf>>

Init ==
    /\ status   = [e \in Events |-> "pending"]
    /\ attempts = [e \in Events |-> 0]
    /\ outcome  = [e \in Events |-> "none"]
    /\ stored   = [e \in Events |-> FALSE]
    /\ pc       = [w \in Workers |-> "idle"]
    /\ batch    = [w \in Workers |-> {}]
    /\ buf      = [w \in Workers |-> {}]

(* extract-text.ts:121 claimOutboxBatch -> RPC bm_claim_outbox_batch:      *)
(* one statement, FOR UPDATE SKIP LOCKED, claims pending rows of ANY type. *)
Claim(w) ==
    /\ pc[w] = "idle"
    /\ \E C \in SUBSET {e \in Events : status[e] = "pending"} :
        /\ C # {}
        /\ status' = [e \in Events |-> IF e \in C THEN "processing" ELSE status[e]]
        /\ batch'  = [batch EXCEPT ![w] = C]
    /\ pc' = [pc EXCEPT ![w] = "loop"]
    /\ UNCHANGED <<attempts, outcome, stored, buf>>

(* extract-text.ts:122 batch.filter(event_type === "extract_text"):        *)
(* other claimed rows are dropped from the loop; nothing updates them.     *)
DropOther(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] \cap OtherEvents :
        batch' = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<status, attempts, outcome, stored, pc, buf>>

(* extract-text.ts:139-143: text extracted -> pushed to enrichedBatch and  *)
(* completeOutbox(event.id, true) sets status 'done' right away.           *)
ExtractOk(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] \cap ExtractEvents :
        /\ outcome' = [outcome EXCEPT ![e] = "ok"]
        /\ buf'     = [buf EXCEPT ![w] = @ \cup {e}]
        /\ status'  = [status EXCEPT ![e] = "done"]
        /\ batch'   = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<attempts, stored, pc>>

(* extract-text.ts:144-153: permanent skip (nothing to fetch) -> 'done'.   *)
ExtractSkip(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] \cap ExtractEvents :
        /\ outcome' = [outcome EXCEPT ![e] = "skip"]
        /\ status'  = [status EXCEPT ![e] = "done"]
        /\ batch'   = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<attempts, stored, pc, buf>>

(* extract-text.ts:134, 156, 160 -> completeOutbox(id, false):             *)
(* attempts+1, back to 'pending' (with backoff) or 'dead' at MaxAttempts.  *)
ExtractFail(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] \cap ExtractEvents :
        /\ attempts' = [attempts EXCEPT ![e] = @ + 1]
        /\ status'   = [status EXCEPT ![e] =
                           IF attempts[e] + 1 >= MaxAttempts THEN "dead" ELSE "pending"]
        /\ batch'    = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<outcome, stored, pc, buf>>

EndLoop(w) ==
    /\ pc[w] = "loop"
    /\ batch[w] = {}
    /\ pc' = [pc EXCEPT ![w] = "persist"]
    /\ UNCHANGED <<status, attempts, outcome, stored, batch, buf>>

(* extract-text.ts:168-169 persistDocumentsToSupabase(enrichedBatch).      *)
(* It upserts in chunks and returns ok:false on a failed chunk; the caller *)
(* ignores the result, so any subset of the batch may end up stored.       *)
Persist(w) ==
    /\ pc[w] = "persist"
    /\ \E S \in (IF PersistCanFail THEN SUBSET buf[w] ELSE {buf[w]}) :
        stored' = [e \in Events |-> stored[e] \/ e \in S]
    /\ buf' = [buf EXCEPT ![w] = {}]
    /\ pc'  = [pc EXCEPT ![w] = "idle"]
    /\ UNCHANGED <<status, attempts, outcome, batch>>

(* The process dies mid-batch. No code path reclaims 'processing' rows.    *)
Crash(w) ==
    /\ CanCrash
    /\ pc[w] \in {"loop", "persist"}
    /\ pc'    = [pc EXCEPT ![w] = "crashed"]
    /\ batch' = [batch EXCEPT ![w] = {}]
    /\ buf'   = [buf EXCEPT ![w] = {}]
    /\ UNCHANGED <<status, attempts, outcome, stored>>

Next ==
    \E w \in Workers :
        \/ Claim(w) \/ DropOther(w) \/ ExtractOk(w) \/ ExtractSkip(w)
        \/ ExtractFail(w) \/ EndLoop(w) \/ Persist(w) \/ Crash(w)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ status \in [Events -> {"pending", "processing", "done", "dead"}]
    /\ outcome \in [Events -> {"none", "ok", "skip"}]
    /\ pc \in [Workers -> {"idle", "loop", "persist", "crashed"}]

Quiescent == \A w \in Workers : pc[w] \in {"idle", "crashed"}

NoSilentLoss ==
    Quiescent =>
        \A e \in Events :
            /\ status[e] = "done" => (outcome[e] = "skip" \/ stored[e])
            /\ status[e] # "processing"
=============================================================================
