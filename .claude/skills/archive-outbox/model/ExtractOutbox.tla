---------------------------- MODULE ExtractOutbox ----------------------------
(***************************************************************************)
(* Model of the archive extract worker: processExtractOutbox in            *)
(* src/lib/archive/jobs/extract-text.ts, the outbox helpers in             *)
(* src/lib/archive/persist.ts, and the SQL functions in                    *)
(* supabase/migrations/009_outbox_integrity.sql (bm_claim_outbox_batch,    *)
(* bm_start_outbox_attempt, bm_complete_outbox, bm_release_outbox).        *)
(*                                                                         *)
(* One worker = one call of processExtractOutbox (cron, /api/archive/jobs  *)
(* or scripts/run-archive-worker.mts). Each action is one SQL function     *)
(* call or one in-process step; see the comments.                          *)
(*                                                                         *)
(* Properties                                                              *)
(*   DoneImpliesStored  an extract event is 'done' only if its text is     *)
(*                      stored in bm_documents or there was nothing to     *)
(*                      extract (permanent skip). Holds in every state.    *)
(*   OthersNeverClaimed rows of another event_type are never 'processing'. *)
(*   AllSettle          every extract event eventually ends 'done' or      *)
(*                      'dead', also when a document kills its worker      *)
(*                      every time it is extracted.                        *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Workers,             \* concurrent processExtractOutbox calls
    ExtractEvents,       \* outbox rows with event_type = 'extract_text'
    OtherEvents,         \* rows of another type (no consumer exists)
    MaxAttempts,         \* OUTBOX_MAX_ATTEMPTS (code: 5)
    PersistCanFail,      \* persistDocumentsToSupabase may return ok:false
    KillDuringExtract,   \* extracting a document may kill the worker, any number of times
    MaxCrashes,          \* other kills (deploy, restart) at any point, at most this many
    LeaseCanExpireEarly  \* a live but slow worker's lease may expire

None == "none"
Events == ExtractEvents \cup OtherEvents

VARIABLES
    status,      \* bm_outbox_events.status
    attempts,    \* bm_outbox_events.attempts
    doneReason,  \* why the row was last marked done: "none" | "skip" | "stored"
    stored,      \* extracted text present in bm_documents.body_text
    pc,          \* worker phase: "idle" | "loop"
    batch,       \* claimed rows not started yet
    inflight,    \* row being extracted, or None
    started,     \* this call started at least one row (time budget check)
    crashes      \* kills outside extraction so far

vars == <<status, attempts, doneReason, stored, pc, batch, inflight, started, crashes>>

Init ==
    /\ status     = [e \in Events |-> "pending"]
    /\ attempts   = [e \in Events |-> 0]
    /\ doneReason = [e \in Events |-> "none"]
    /\ stored     = [e \in Events |-> FALSE]
    /\ pc         = [w \in Workers |-> "idle"]
    /\ batch      = [w \in Workers |-> {}]
    /\ inflight   = [w \in Workers |-> None]
    /\ started    = [w \in Workers |-> FALSE]
    /\ crashes    = 0

Held(e) == \E w \in Workers : e \in batch[w] \/ inflight[w] = e

(* A 'processing' row is claimable again once its lease ran out. With a    *)
(* 30-minute lease and a 240 s time budget that means its worker died,     *)
(* unless LeaseCanExpireEarly models a live worker slower than the lease.  *)
LeaseExpired(e) == status[e] = "processing" /\ (LeaseCanExpireEarly \/ ~Held(e))

(* bm_complete_outbox(id, false): attempts were counted at start; back to  *)
(* 'pending' or 'dead' at the limit; only a row still in 'processing'.     *)
FailedStatus(e) == IF attempts[e] >= MaxAttempts THEN "dead" ELSE "pending"

(* bm_claim_outbox_batch(limit, 'extract_text', lease, max_attempts): one  *)
(* call. First parks stale claims that used their last attempt as 'dead',  *)
(* then claims pending or lease-expired extract rows (SKIP LOCKED).        *)
Claim(w) ==
    /\ pc[w] = "idle"
    /\ LET parked == {e \in ExtractEvents : LeaseExpired(e) /\ attempts[e] >= MaxAttempts}
           candidates == {e \in ExtractEvents \ parked : status[e] = "pending" \/ LeaseExpired(e)}
       IN \E C \in SUBSET candidates :
            /\ C # {} \/ parked # {}
            /\ status' = [e \in Events |->
                            IF e \in parked THEN "dead"
                            ELSE IF e \in C THEN "processing"
                            ELSE status[e]]
            /\ batch' = [batch EXCEPT ![w] = C]
            /\ pc'    = [pc EXCEPT ![w] = IF C = {} THEN "idle" ELSE "loop"]
    /\ started' = [started EXCEPT ![w] = FALSE]
    /\ UNCHANGED <<attempts, doneReason, stored, inflight, crashes>>

(* Next row: bm_start_outbox_attempt. Counts an attempt if the row is      *)
(* still 'processing'; otherwise (lease taken over, finished) skip it.     *)
Begin(w) ==
    /\ pc[w] = "loop"
    /\ inflight[w] = None
    /\ \E e \in batch[w] :
        /\ batch' = [batch EXCEPT ![w] = @ \ {e}]
        /\ IF status[e] = "processing"
             THEN /\ attempts' = [attempts EXCEPT ![e] = @ + 1]
                  /\ inflight' = [inflight EXCEPT ![w] = e]
                  /\ started'  = [started EXCEPT ![w] = TRUE]
             ELSE UNCHANGED <<attempts, inflight, started>>
    /\ UNCHANGED <<status, doneReason, stored, pc, crashes>>

(* Text extracted and persistDocumentsToSupabase([doc]) reports ok         *)
(* -> bm_complete_outbox(id, true).                                        *)
StoreOk(w) ==
    /\ inflight[w] # None
    /\ LET e == inflight[w] IN
        /\ stored' = [stored EXCEPT ![e] = TRUE]
        /\ IF status[e] = "processing"
             THEN /\ status'     = [status EXCEPT ![e] = "done"]
                  /\ doneReason' = [doneReason EXCEPT ![e] = "stored"]
             ELSE UNCHANGED <<status, doneReason>>
    /\ inflight' = [inflight EXCEPT ![w] = None]
    /\ UNCHANGED <<attempts, pc, batch, started, crashes>>

(* Text extracted but the store reports ok:false (rows may still have      *)
(* been written, e.g. when the topics step fails) -> complete(id, false).  *)
StoreFail(w) ==
    /\ PersistCanFail
    /\ inflight[w] # None
    /\ LET e == inflight[w] IN
        /\ \E written \in BOOLEAN : stored' = [stored EXCEPT ![e] = @ \/ written]
        /\ IF status[e] = "processing"
             THEN status' = [status EXCEPT ![e] = FailedStatus(e)]
             ELSE UNCHANGED status
    /\ inflight' = [inflight EXCEPT ![w] = None]
    /\ UNCHANGED <<attempts, doneReason, pc, batch, started, crashes>>

(* Permanent skip (nothing to fetch) -> complete(id, true).                *)
Skip(w) ==
    /\ inflight[w] # None
    /\ LET e == inflight[w] IN
        IF status[e] = "processing"
          THEN /\ status'     = [status EXCEPT ![e] = "done"]
               /\ doneReason' = [doneReason EXCEPT ![e] = "skip"]
          ELSE UNCHANGED <<status, doneReason>>
    /\ inflight' = [inflight EXCEPT ![w] = None]
    /\ UNCHANGED <<attempts, stored, pc, batch, started, crashes>>

(* Not found, extraction failed, or exception -> complete(id, false).      *)
Fail(w) ==
    /\ inflight[w] # None
    /\ LET e == inflight[w] IN
        IF status[e] = "processing"
          THEN status' = [status EXCEPT ![e] = FailedStatus(e)]
          ELSE UNCHANGED status
    /\ inflight' = [inflight EXCEPT ![w] = None]
    /\ UNCHANGED <<attempts, doneReason, stored, pc, batch, started, crashes>>

(* Time budget reached (only checked after a row was started):             *)
(* bm_release_outbox(unstarted ids) hands them back without an attempt.    *)
Release(w) ==
    /\ pc[w] = "loop"
    /\ inflight[w] = None
    /\ started[w]
    /\ batch[w] # {}
    /\ status' = [e \in Events |->
                    IF e \in batch[w] /\ status[e] = "processing" THEN "pending" ELSE status[e]]
    /\ batch'  = [batch EXCEPT ![w] = {}]
    /\ pc'     = [pc EXCEPT ![w] = "idle"]
    /\ UNCHANGED <<attempts, doneReason, stored, inflight, started, crashes>>

EndLoop(w) ==
    /\ pc[w] = "loop"
    /\ inflight[w] = None
    /\ batch[w] = {}
    /\ pc' = [pc EXCEPT ![w] = "idle"]
    /\ UNCHANGED <<status, attempts, doneReason, stored, batch, inflight, started, crashes>>

Die(w) ==
    /\ pc'       = [pc EXCEPT ![w] = "idle"]
    /\ batch'    = [batch EXCEPT ![w] = {}]
    /\ inflight' = [inflight EXCEPT ![w] = None]
    /\ UNCHANGED <<status, attempts, doneReason, stored, started>>

(* Extracting the in-flight document kills the process (memory, Vercel     *)
(* maxDuration). Its attempt was already counted by Begin.                 *)
KillWhileExtracting(w) ==
    /\ KillDuringExtract
    /\ inflight[w] # None
    /\ Die(w)
    /\ UNCHANGED crashes

(* Any other kill (deploy, restart), bounded.                              *)
Crash(w) ==
    /\ crashes < MaxCrashes
    /\ pc[w] = "loop"
    /\ Die(w)
    /\ crashes' = crashes + 1

Work(w) ==
    \/ Claim(w) \/ Begin(w) \/ StoreOk(w) \/ StoreFail(w) \/ Skip(w) \/ Fail(w)
    \/ Release(w) \/ EndLoop(w)

Next == \E w \in Workers : Work(w) \/ KillWhileExtracting(w) \/ Crash(w)

Spec == Init /\ [][Next]_vars /\ \A w \in Workers : WF_vars(Work(w))

TypeOK ==
    /\ status \in [Events -> {"pending", "processing", "done", "dead"}]
    /\ doneReason \in [Events -> {"none", "skip", "stored"}]
    /\ pc \in [Workers -> {"idle", "loop"}]

DoneImpliesStored ==
    \A e \in ExtractEvents :
        status[e] = "done" => (doneReason[e] = "skip" \/ stored[e])

OthersNeverClaimed == \A e \in OtherEvents : status[e] # "processing"

AllSettle == <>[](\A e \in ExtractEvents : status[e] \in {"done", "dead"})
=============================================================================
