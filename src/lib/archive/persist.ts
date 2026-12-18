import { createServiceClient } from "@/lib/supabase/admin";
import { isArchivePipelineEnabled } from "@/lib/archive/config";
import type { ArchiveRunCounters, ArchiveRunStatus, ArchiveSyncMode } from "@/lib/archive/types";
import { hashPayload } from "@/lib/archive/hash";

export { hashPayload };

export type CheckpointRow = {
  id: string;
  source_id: string;
  stream_key: string;
  cursor_value: string | null;
  watermark: string | null;
  window_from: string | null;
  window_to: string | null;
  status: string;
  metadata: Record<string, unknown>;
  updated_at: string;
};

export type SyncRunRow = {
  id: string;
  source_id: string;
  run_type: ArchiveSyncMode;
  status: ArchiveRunStatus;
  stream_key: string;
  date_from: string | null;
  date_to: string | null;
  page_budget: number | null;
  counters: ArchiveRunCounters;
  error_class: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
};

function clientOrNull() {
  if (!isArchivePipelineEnabled()) return null;
  return createServiceClient();
}

export async function getCheckpoint(
  sourceId: string,
  streamKey = "default",
): Promise<CheckpointRow | null> {
  const supabase = clientOrNull();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("bm_sync_checkpoints")
    .select("*")
    .eq("source_id", sourceId)
    .eq("stream_key", streamKey)
    .maybeSingle();
  if (error) {
    console.warn("[archive] getCheckpoint:", error.message);
    return null;
  }
  return data as CheckpointRow | null;
}

export async function upsertCheckpoint(input: {
  sourceId: string;
  streamKey?: string;
  cursorValue?: string | null;
  watermark?: string | null;
  windowFrom?: string | null;
  windowTo?: string | null;
  status?: string;
  metadata?: Record<string, unknown>;
}): Promise<CheckpointRow | null> {
  const supabase = clientOrNull();
  if (!supabase) return null;
  const streamKey = input.streamKey ?? "default";
  const row = {
    source_id: input.sourceId,
    stream_key: streamKey,
    cursor_value: input.cursorValue ?? null,
    watermark: input.watermark ?? null,
    window_from: input.windowFrom ?? null,
    window_to: input.windowTo ?? null,
    status: input.status ?? "active",
    metadata: input.metadata ?? {},
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from("bm_sync_checkpoints")
    .upsert(row, { onConflict: "source_id,stream_key" })
    .select("*")
    .maybeSingle();
  if (error) {
    console.warn("[archive] upsertCheckpoint:", error.message);
    return null;
  }
  return data as CheckpointRow | null;
}

export async function createSyncRun(input: {
  sourceId: string;
  runType: ArchiveSyncMode;
  streamKey?: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  pageBudget?: number | null;
  dryRun?: boolean;
}): Promise<SyncRunRow | null> {
  const supabase = clientOrNull();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("bm_sync_runs")
    .insert({
      source_id: input.sourceId,
      run_type: input.runType,
      status: "queued",
      stream_key: input.streamKey ?? "default",
      date_from: input.dateFrom ?? null,
      date_to: input.dateTo ?? null,
      page_budget: input.pageBudget ?? null,
      dry_run: input.dryRun ?? false,
      counters: {},
    })
    .select("*")
    .maybeSingle();
  if (error) {
    console.warn("[archive] createSyncRun:", error.message);
    return null;
  }
  return data as SyncRunRow | null;
}

export async function updateSyncRun(
  runId: string,
  patch: {
    status?: ArchiveRunStatus;
    counters?: ArchiveRunCounters;
    errorClass?: string | null;
    errorMessage?: string | null;
    startedAt?: string | null;
    finishedAt?: string | null;
  },
): Promise<void> {
  const supabase = clientOrNull();
  if (!supabase) return;
  const row: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.counters !== undefined) row.counters = patch.counters;
  if (patch.errorClass !== undefined) row.error_class = patch.errorClass;
  if (patch.errorMessage !== undefined) row.error_message = patch.errorMessage;
  if (patch.startedAt !== undefined) row.started_at = patch.startedAt;
  if (patch.finishedAt !== undefined) row.finished_at = patch.finishedAt;
  const { error } = await supabase.from("bm_sync_runs").update(row).eq("id", runId);
  if (error) console.warn("[archive] updateSyncRun:", error.message);
}

export async function persistRawRecords(input: {
  sourceId: string;
  syncRunId?: string | null;
  records: Array<{
    externalId: string;
    sourceVersion?: string | null;
    rawHash: string;
    payload: unknown;
    contentType?: string | null;
    httpStatus?: number | null;
    isTombstone?: boolean;
  }>;
}): Promise<number> {
  const supabase = clientOrNull();
  if (!supabase || input.records.length === 0) return 0;
  const rows = input.records.map((r) => ({
    source_id: input.sourceId,
    external_id: r.externalId,
    source_version: r.sourceVersion ?? null,
    raw_hash: r.rawHash,
    content_type: r.contentType ?? "application/json",
    payload: r.payload as object,
    http_status: r.httpStatus ?? null,
    sync_run_id: input.syncRunId ?? null,
    is_tombstone: r.isTombstone ?? false,
    fetched_at: new Date().toISOString(),
  }));
  const { data, error } = await supabase
    .from("bm_raw_records")
    .upsert(rows, { onConflict: "source_id,external_id,raw_hash", ignoreDuplicates: true })
    .select("id");
  if (error) {
    console.warn("[archive] persistRawRecords:", error.message);
    return 0;
  }
  return data?.length ?? 0;
}

/** The only outbox event type with a consumer (processExtractOutbox). */
export type ExtractTextPayload = {
  sourceId: string;
  externalId: string;
  documentId: string;
};

/**
 * Queue text extraction for documents. Goes through `bm_enqueue_outbox`
 * (migration 009), which skips a document that already has a pending event.
 * Returns the ids of newly queued events, or the error that stopped queueing:
 * callers must treat an error as a failed run, because their checkpoint has
 * already moved past these documents.
 */
export async function enqueueExtractText(
  payloads: ExtractTextPayload[],
): Promise<{ ids: string[]; error: string | null }> {
  const supabase = clientOrNull();
  if (!supabase || payloads.length === 0) return { ids: [], error: null };

  const OUTBOX_INSERT_CHUNK = 100;
  const ids: string[] = [];
  for (let i = 0; i < payloads.length; i += OUTBOX_INSERT_CHUNK) {
    const events = payloads.slice(i, i + OUTBOX_INSERT_CHUNK).map((payload) => ({
      event_type: "extract_text",
      payload,
      dedupe_key: `extract_text:${payload.sourceId}:${payload.externalId}`,
    }));
    const { data, error } = await supabase.rpc("bm_enqueue_outbox", { events });
    if (error) return { ids, error: `extractie niet in de wachtrij gezet: ${error.message}` };
    ids.push(...((data as string[] | null) ?? []));
  }
  return { ids, error: null };
}

/**
 * A claim is a lease: a row left in 'processing' longer than this is claimable
 * again (its worker died). Must exceed the longest processExtractOutbox call;
 * its time budget keeps a call under Vercel's 300 s limit.
 */
export const OUTBOX_LEASE_SECONDS = 30 * 60;
/** Attempts per row, counted when work on it starts; then 'dead'. */
export const OUTBOX_MAX_ATTEMPTS = 5;

export async function claimExtractBatch(
  limit = 25,
): Promise<Array<{ id: string; payload: Record<string, unknown> }>> {
  const supabase = clientOrNull();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("bm_claim_outbox_batch", {
    claim_limit: limit,
    claim_event_type: "extract_text",
    lease_seconds: OUTBOX_LEASE_SECONDS,
    max_attempts: OUTBOX_MAX_ATTEMPTS,
  });
  if (error) {
    console.warn("[archive] claimExtractBatch:", error.message);
    return [];
  }
  return ((data as Array<{ id: string; payload: Record<string, unknown> | null }> | null) ?? []).map(
    (row) => ({ id: row.id, payload: row.payload ?? {} }),
  );
}

/**
 * Count an attempt before working on a claimed row. False when the row is no
 * longer 'processing' (finished or released): skip it. A row whose lease
 * another worker took over is still 'processing', so both may work on it;
 * that repeats work but loses none.
 */
export async function startOutboxAttempt(id: string): Promise<boolean> {
  const supabase = clientOrNull();
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("bm_start_outbox_attempt", { event_id: id });
  if (error) {
    console.warn("[archive] startOutboxAttempt:", error.message);
    return false;
  }
  return typeof data === "number";
}

/** Finish a claimed row: done, or pending/dead with the error (SQL decides). */
export async function completeOutbox(
  id: string,
  ok: boolean,
  errorMessage?: string,
): Promise<void> {
  const supabase = clientOrNull();
  if (!supabase) return;
  const { error } = await supabase.rpc("bm_complete_outbox", {
    event_id: id,
    ok,
    error_message: errorMessage ?? null,
    max_attempts: OUTBOX_MAX_ATTEMPTS,
  });
  if (error) console.warn("[archive] completeOutbox:", error.message);
}

/** Hand back claimed rows that were not started, without using an attempt. */
export async function releaseOutbox(ids: string[]): Promise<void> {
  const supabase = clientOrNull();
  if (!supabase || ids.length === 0) return;
  const { error } = await supabase.rpc("bm_release_outbox", { event_ids: ids });
  if (error) console.warn("[archive] releaseOutbox:", error.message);
}

/**
 * Dual-write NL cross-walk identifiers onto an existing document version.
 * Safe no-op when archive pipeline is off or version id is missing.
 * Does not merge documents — only stores lookup keys for linking.
 */
export async function persistDocumentIdentifiers(input: {
  documentVersionId: string;
  identifiers: Array<{ idType: string; idValue: string }>;
}): Promise<number> {
  const supabase = clientOrNull();
  if (!supabase || !input.documentVersionId || input.identifiers.length === 0) {
    return 0;
  }
  const rows = input.identifiers
    .filter((id) => id.idType.trim() && id.idValue.trim())
    .map((id) => ({
      document_version_id: input.documentVersionId,
      id_type: id.idType.trim(),
      id_value: id.idValue.trim(),
    }));
  if (rows.length === 0) return 0;
  const { data, error } = await supabase
    .from("bm_document_identifiers")
    .upsert(rows, {
      onConflict: "id_type,id_value,document_version_id",
      ignoreDuplicates: true,
    })
    .select("id");
  if (error) {
    console.warn("[archive] persistDocumentIdentifiers:", error.message);
    return 0;
  }
  return data?.length ?? 0;
}

/**
 * Ensure an active archive version row exists, then dual-write identifiers.
 * Idempotent on (source_id, external_id, version_ordinal=1). Failures are
 * logged and never throw — catalog persist must stay successful.
 */
export async function persistDocumentVersionWithIdentifiers(input: {
  documentId?: string | null;
  sourceId: string;
  externalId: string;
  title: string;
  summary?: string;
  publishedAt?: string | null;
  modifiedAt?: string | null;
  sourceUrl?: string | null;
  normalised?: Record<string, unknown>;
  identifiers: Array<{ idType: string; idValue: string }>;
}): Promise<{ versionId: string | null; identifiersWritten: number }> {
  const supabase = clientOrNull();
  if (!supabase || !input.sourceId || !input.externalId) {
    return { versionId: null, identifiersWritten: 0 };
  }

  const { data: existing, error: lookupError } = await supabase
    .from("bm_document_versions")
    .select("id")
    .eq("source_id", input.sourceId)
    .eq("external_id", input.externalId)
    .eq("is_active", true)
    .order("version_ordinal", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lookupError) {
    console.warn(
      "[archive] persistDocumentVersionWithIdentifiers lookup:",
      lookupError.message,
    );
    return { versionId: null, identifiersWritten: 0 };
  }

  let versionId = (existing as { id?: string } | null)?.id ?? null;

  if (!versionId) {
    const { data: inserted, error: insertError } = await supabase
      .from("bm_document_versions")
      .upsert(
        {
          document_id: input.documentId ?? null,
          source_id: input.sourceId,
          external_id: input.externalId,
          version_ordinal: 1,
          title: input.title || input.externalId,
          summary: input.summary ?? "",
          published_at: input.publishedAt ?? null,
          modified_at: input.modifiedAt ?? null,
          source_url: input.sourceUrl ?? null,
          normalised: input.normalised ?? {},
          is_active: true,
          is_tombstone: false,
        },
        { onConflict: "source_id,external_id,version_ordinal" },
      )
      .select("id")
      .maybeSingle();

    if (insertError) {
      console.warn(
        "[archive] persistDocumentVersionWithIdentifiers insert:",
        insertError.message,
      );
      return { versionId: null, identifiersWritten: 0 };
    }
    versionId = (inserted as { id?: string } | null)?.id ?? null;
  } else if (input.documentId) {
    // Best-effort link to bm_documents UUID when version pre-existed.
    await supabase
      .from("bm_document_versions")
      .update({ document_id: input.documentId })
      .eq("id", versionId)
      .is("document_id", null);
  }

  if (!versionId || input.identifiers.length === 0) {
    return { versionId, identifiersWritten: 0 };
  }

  const identifiersWritten = await persistDocumentIdentifiers({
    documentVersionId: versionId,
    identifiers: input.identifiers,
  });
  return { versionId, identifiersWritten };
}
