import { createServiceClient } from "@/lib/supabase/admin";
import { isArchivePipelineEnabled } from "@/lib/archive/config";
import { createSyncRun, updateSyncRun } from "@/lib/archive/persist";

/**
 * Compare upstream total (from last checkpoint metadata) vs raw/canonical counts.
 */
export async function runReconcile(sourceId: string): Promise<{
  ok: boolean;
  upstreamTotal: number | null;
  rawCount: number | null;
  documentCount: number | null;
  delta: number | null;
  message?: string;
}> {
  if (!isArchivePipelineEnabled()) {
    return {
      ok: false,
      upstreamTotal: null,
      rawCount: null,
      documentCount: null,
      delta: null,
      message: "ARCHIVE_PIPELINE_ENABLED staat uit",
    };
  }

  const run = await createSyncRun({
    sourceId,
    runType: "reconcile",
    streamKey: "reconcile",
  });
  if (run) {
    await updateSyncRun(run.id, {
      status: "running",
      startedAt: new Date().toISOString(),
    });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return {
      ok: false,
      upstreamTotal: null,
      rawCount: null,
      documentCount: null,
      delta: null,
      message: "Geen service-role client",
    };
  }

  const [raw, docs, checkpoint] = await Promise.all([
    supabase
      .from("bm_raw_records")
      .select("id", { count: "exact", head: true })
      .eq("source_id", sourceId)
      .eq("is_tombstone", false),
    supabase
      .from("bm_documents")
      .select("id", { count: "exact", head: true })
      .eq("source", sourceId),
    supabase
      .from("bm_sync_checkpoints")
      .select("metadata")
      .eq("source_id", sourceId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const upstreamTotal =
    typeof (checkpoint.data as { metadata?: { upstreamTotal?: number } } | null)
      ?.metadata?.upstreamTotal === "number"
      ? (checkpoint.data as { metadata: { upstreamTotal: number } }).metadata
          .upstreamTotal
      : null;

  const rawCount = raw.count ?? null;
  const documentCount = docs.count ?? null;
  const delta =
    upstreamTotal != null && rawCount != null ? upstreamTotal - rawCount : null;

  const counters = {
    upstreamTotal: upstreamTotal ?? undefined,
    rawStored: rawCount ?? undefined,
    normalised: documentCount ?? undefined,
  };

  if (run) {
    await updateSyncRun(run.id, {
      status: "completed",
      counters,
      finishedAt: new Date().toISOString(),
    });
  }

  return {
    ok: true,
    upstreamTotal,
    rawCount,
    documentCount,
    delta,
    message:
      upstreamTotal == null
        ? "Upstream total onbekend — toon geen 100% coverage"
        : undefined,
  };
}
