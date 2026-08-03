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

export async function enqueueOutbox(
  eventType: "extract_text" | "index_fts" | "download_asset" | "reconcile",
  payload: Record<string, unknown>,
): Promise<string | null> {
  const supabase = clientOrNull();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("bm_outbox_events")
    .insert({
      event_type: eventType,
      payload,
      status: "pending",
    })
    .select("id")
    .maybeSingle();
  if (error) {
    console.warn("[archive] enqueueOutbox:", error.message);
    return null;
  }
  return (data as { id: string } | null)?.id ?? null;
}

export async function claimOutboxBatch(
  limit = 25,
): Promise<Array<{ id: string; event_type: string; payload: Record<string, unknown>; attempts: number }>> {
  const supabase = clientOrNull();
  if (!supabase) return [];
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("bm_outbox_events")
    .select("id, event_type, payload, attempts")
    .eq("status", "pending")
    .lte("available_at", now)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error || !data?.length) {
    if (error) console.warn("[archive] claimOutboxBatch:", error.message);
    return [];
  }
  const ids = data.map((d) => d.id as string);
  await supabase
    .from("bm_outbox_events")
    .update({ status: "processing", updated_at: now })
    .in("id", ids);
  return data as Array<{
    id: string;
    event_type: string;
    payload: Record<string, unknown>;
    attempts: number;
  }>;
}

export async function completeOutbox(
  id: string,
  ok: boolean,
  errorMessage?: string,
): Promise<void> {
  const supabase = clientOrNull();
  if (!supabase) return;
  if (ok) {
    await supabase
      .from("bm_outbox_events")
      .update({ status: "done", updated_at: new Date().toISOString() })
      .eq("id", id);
    return;
  }
  const { data } = await supabase
    .from("bm_outbox_events")
    .select("attempts")
    .eq("id", id)
    .maybeSingle();
  const attempts = ((data as { attempts?: number } | null)?.attempts ?? 0) + 1;
  const dead = attempts >= 5;
  const backoffMin = Math.min(60, 2 ** attempts);
  await supabase
    .from("bm_outbox_events")
    .update({
      status: dead ? "dead" : "pending",
      attempts,
      last_error: errorMessage ?? "unknown",
      available_at: new Date(Date.now() + backoffMin * 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
}
