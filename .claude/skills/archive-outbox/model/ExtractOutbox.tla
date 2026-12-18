---------------------------- MODULE ExtractOutbox ----------------------------
(***************************************************************************)
(* Model of the archive extract worker: processExtractOutbox and           *)
(* storeExtractedTexts in src/lib/archive/jobs/extract-text.ts,            *)
(* claimExtractBatch / completeOutbox in src/lib/archive/persist.ts, and   *)
(* the SQL bm_claim_outbox_batch in                                        *)
(* supabase/migrations/009_outbox_integrity.sql.                           *)
(*                                                                         *)
(* One worker = one call of processExtractOutbox (cron, /api/archive/jobs  *)
(* or scripts/run-archive-worker.mts). Each action is one database         *)
(* statement or one in-process step of that function; see the comments.   *)
(*                                                                         *)
(* Properties                                                              *)
(*   DoneImpliesStored  an extract event is 'done' only if its text is     *)
(*                      stored in bm_documents or there was nothing to     *)
(*                      extract (permanent skip). Holds in every state.    *)
(*   OthersNeverClaimed rows of another event_type are never 'processing'. *)
(*   AllSettle          every extract event eventually ends 'done' or      *)
(*                      'dead': nothing stays pending/processing forever.  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Workers,             \* concurrent processExtractOutbox calls
    ExtractEvents,       \* outbox rows with event_type = 'extract_text'
    OtherEvents,         \* rows of another type (no consumer exists)
    MaxAttempts,         \* completeOutbox marks 'dead' at attempts >= this (code: 5)
    PersistCanFail,      \* persistDocumentsToSupabase may return ok:false
    MaxCrashes,          \* how many times a worker may die mid-batch
    LeaseCanExpireEarly  \* a live but slow worker's lease may expire

Events == ExtractEvents \cup OtherEvents

VARIABLES
    status,      \* bm_outbox_events.status
    attempts,    \* bm_outbox_events.attempts
    doneReason,  \* why the row was last marked done: "none" | "skip" | "stored"
    stored,      \* extracted text present in bm_documents.body_text
    pc,          \* worker phase: "idle" | "loop" | "persist"
    batch,       \* claimed events the worker has not handled yet
    buf,         \* extractedDocs: events whose text awaits storeExtractedTexts
    crashes      \* crashes so far

vars == <<status, attempts, doneReason, stored, pc, batch, buf, crashes>>

Init ==
    /\ status     = [e \in Events |-> "pending"]
    /\ attempts   = [e \in Events |-> 0]
    /\ doneReason = [e \in Events |-> "none"]
    /\ stored     = [e \in Events |-> FALSE]
    /\ pc         = [w \in Workers |-> "idle"]
    /\ batch      = [w \in Workers |-> {}]
    /\ buf        = [w \in Workers |-> {}]
    /\ crashes    = 0

Held(e) == \E w \in Workers : e \in batch[w] \cup buf[w]

(* A 'processing' row is claimable again once its lease ran out. With a    *)
(* 30-minute lease that means its worker died, unless LeaseCanExpireEarly  *)
(* models a live worker slower than the lease.                             *)
LeaseExpired(e) == status[e] = "processing" /\ (LeaseCanExpireEarly \/ ~Held(e))

(* Failure transition of completeOutbox(id, false): attempts+1, back to    *)
(* 'pending' or 'dead'. Guarded by status = 'processing' (persist.ts).     *)
Failed(e) == IF attempts[e] + 1 >= MaxAttempts THEN "dead" ELSE "pending"

(* processExtractOutbox -> claimExtractBatch -> RPC                        *)
(* bm_claim_outbox_batch(limit, 'extract_text', lease) (009): one          *)
(* statement, FOR UPDATE SKIP LOCKED, pending or lease-expired extract     *)
(* rows only.                                                              *)
Claim(w) ==
    /\ pc[w] = "idle"
    /\ \E C \in SUBSET {e \in ExtractEvents : status[e] = "pending" \/ LeaseExpired(e)} :
        /\ C # {}
        /\ status' = [e \in Events |-> IF e \in C THEN "processing" ELSE status[e]]
        /\ batch'  = [batch EXCEPT ![w] = C]
    /\ pc' = [pc EXCEPT ![w] = "loop"]
    /\ UNCHANGED <<attempts, doneReason, stored, buf, crashes>>

(* Text extracted: pushed to extractedDocs; the row stays 'processing'.    *)
ExtractOk(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] :
        /\ buf'   = [buf EXCEPT ![w] = @ \cup {e}]
        /\ batch' = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<status, attempts, doneReason, stored, pc, crashes>>

(* Permanent skip (nothing to fetch): completeOutbox(id, true).            *)
ExtractSkip(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] :
        /\ IF status[e] = "processing"
             THEN /\ status'     = [status EXCEPT ![e] = "done"]
                  /\ doneReason' = [doneReason EXCEPT ![e] = "skip"]
             ELSE UNCHANGED <<status, doneReason>>
        /\ batch' = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<attempts, stored, pc, buf, crashes>>

(* Document not found, extraction failed, or exception:                    *)
(* completeOutbox(id, false).                                              *)
ExtractFail(w) ==
    /\ pc[w] = "loop"
    /\ \E e \in batch[w] :
        /\ IF status[e] = "processing"
             THEN /\ status'   = [status EXCEPT ![e] = Failed(e)]
                  /\ attempts' = [attempts EXCEPT ![e] = @ + 1]
             ELSE UNCHANGED <<status, attempts>>
        /\ batch' = [batch EXCEPT ![w] = @ \ {e}]
    /\ UNCHANGED <<doneReason, stored, pc, buf, crashes>>

EndLoop(w) ==
    /\ pc[w] = "loop"
    /\ batch[w] = {}
    /\ pc' = [pc EXCEPT ![w] = "persist"]
    /\ UNCHANGED <<status, attempts, doneReason, stored, batch, buf, crashes>>

(* storeExtractedTexts: batch upsert, on failure one by one. T = documents *)
(* whose text reached bm_documents (ok:false can still follow upserted     *)
(* rows, e.g. when the topics step fails); S = documents whose store       *)
(* reported ok, which get completeOutbox(id, true); the rest (id, false).  *)
Persist(w) ==
    /\ pc[w] = "persist"
    /\ \E T \in (IF PersistCanFail THEN SUBSET buf[w] ELSE {buf[w]}) :
       \E S \in (IF PersistCanFail THEN SUBSET T ELSE {T}) :
        /\ stored' = [e \in Events |-> stored[e] \/ e \in T]
        /\ status' = [e \in Events |->
                        IF e \in buf[w] /\ status[e] = "processing"
                          THEN (IF e \in S THEN "done" ELSE Failed(e))
                          ELSE status[e]]
        /\ attempts' = [e \in Events |->
                        IF e \in buf[w] \ S /\ status[e] = "processing"
                          THEN attempts[e] + 1 ELSE attempts[e]]
        /\ doneReason' = [e \in Events |->
                        IF e \in S /\ status[e] = "processing"
                          THEN "stored" ELSE doneReason[e]]
    /\ buf' = [buf EXCEPT ![w] = {}]
    /\ pc'  = [pc EXCEPT ![w] = "idle"]
    /\ UNCHANGED <<batch, crashes>>

(* The process dies mid-batch (Vercel maxDuration, kill, deploy); the next *)
(* cron or worker run starts fresh. Its claims stay 'processing'.          *)
Crash(w) ==
    /\ crashes < MaxCrashes
    /\ pc[w] \in {"loop", "persist"}
    /\ pc'      = [pc EXCEPT ![w] = "idle"]
    /\ batch'   = [batch EXCEPT ![w] = {}]
    /\ buf'     = [buf EXCEPT ![w] = {}]
    /\ crashes' = crashes + 1
    /\ UNCHANGED <<status, attempts, doneReason, stored>>

Work(w) ==
    \/ Claim(w) \/ ExtractOk(w) \/ ExtractSkip(w) \/ ExtractFail(w)
    \/ EndLoop(w) \/ Persist(w)

Next == \E w \in Workers : Work(w) \/ Crash(w)

Spec == Init /\ [][Next]_vars /\ \A w \in Workers : WF_vars(Work(w))

TypeOK ==
    /\ status \in [Events -> {"pending", "processing", "done", "dead"}]
    /\ doneReason \in [Events -> {"none", "skip", "stored"}]
    /\ pc \in [Workers -> {"idle", "loop", "persist"}]

DoneImpliesStored ==
    \A e \in ExtractEvents :
        status[e] = "done" => (doneReason[e] = "skip" \/ stored[e])

OthersNeverClaimed == \A e \in OtherEvents : status[e] # "processing"

AllSettle == <>[](\A e \in ExtractEvents : status[e] \in {"done", "dead"})
=============================================================================
