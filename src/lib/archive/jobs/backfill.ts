import {
  createSyncRun,
  enqueueOutbox,
  getCheckpoint,
  persistRawRecords,
  updateSyncRun,
  upsertCheckpoint,
} from "@/lib/archive/persist";
import { hashPayload } from "@/lib/archive/hash";
import {
  getWorkerPageBudget,
  isArchivePipelineEnabled,
  isSourceBackfillEnabled,
  resolveSinceDate,
} from "@/lib/archive/config";
import type { ArchiveRunCounters, SourcePage } from "@/lib/archive/types";
import type { Document } from "@/lib/types";
import {
  bodyLooksSubstantive,
  extractLooksSuccessful,
} from "@/lib/archive/text-quality";

/** Documents that should get an extract_text outbox event after persist. */
export function documentNeedsTextExtract(doc: Document): boolean {
  if (extractLooksSuccessful(doc.metadata, doc.bodyText)) return false;
  if (doc.metadata.resourceExtracted === true) return false;
  // Permanent failure already recorded — do not re-enqueue forever.
  if (
    doc.metadata.resourceExtracted === false &&
    (doc.metadata.resourceProcessedAt || doc.metadata.textExtractedAt)
  ) {
    return false;
  }
  if (
    bodyLooksSubstantive(doc.bodyText) &&
    (doc.metadata.resourceProcessedAt || doc.metadata.textExtractedAt)
  ) {
    return false;
  }

  return (
    (doc.source === "tweede_kamer" && Boolean(doc.metadata.contentType)) ||
    doc.source === "officiele_bekendmakingen" ||
    doc.source === "bwb" ||
    doc.source === "rijksoverheid" ||
    doc.source === "eerste_kamer"
  );
}

export type BackfillJobInput = {
  sourceId: string;
  streamKey?: string;
  dateFrom?: string;
  dateTo?: string;
  pageBudget?: number;
  dryRun?: boolean;
  mode?: "backfill" | "incremental";
};

export type BackfillJobResult = {
  ok: boolean;
  runId: string | null;
  counters: ArchiveRunCounters;
  hasMore: boolean;
  nextCursor: string | null;
  message?: string;
  documents: Document[];
};

type PageFetcher = (args: {
  sourceId: string;
  cursor: string | null;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
}) => Promise<{
  page: SourcePage;
  documents: Document[];
}>;

/**
 * Bounded batch job: one checkpoint window / page budget.
 * Cron and HTTP handlers must call this (or enqueue) — never unbounded loops.
 */
export async function runBackfillBatch(
  input: BackfillJobInput,
  fetchPage: PageFetcher,
): Promise<BackfillJobResult> {
  const mode = input.mode ?? "backfill";
  // Dated windows get their own checkpoint so SyncFeed skiptokens don't
  // collide with OData page cursors (and so canaries can resume cleanly).
  // `backfill-b2` = date-bounded OEP/BWB queries (upper dateTo). Old
  // `backfill:from:to` cursors pointed into unbounded result sets and must
  // not be reused — checkpoints are preserved, not deleted.
  const streamKey =
    input.streamKey ??
    (mode === "backfill" && (input.dateFrom || input.dateTo)
      ? `backfill-b2:${input.dateFrom ?? ""}:${input.dateTo ?? ""}`
      : mode === "backfill"
        ? "backfill"
        : "default");
  const pageBudget = input.pageBudget ?? getWorkerPageBudget(input.sourceId);

  if (mode === "backfill" && !isSourceBackfillEnabled(input.sourceId)) {
    return {
      ok: false,
      runId: null,
      counters: {},
      hasMore: false,
      nextCursor: null,
      message: `Backfill uitgeschakeld voor ${input.sourceId} (zet SOURCE_${input.sourceId.toUpperCase()}_BACKFILL_ENABLED + ARCHIVE_PIPELINE_ENABLED)`,
      documents: [],
    };
  }

  const dateFrom =
    input.dateFrom ??
    resolveSinceDate(input.sourceId, {
      historical: mode === "backfill",
    });

  const run = await createSyncRun({
    sourceId: input.sourceId,
    runType: mode,
    streamKey,
    dateFrom: dateFrom ?? null,
    dateTo: input.dateTo ?? null,
    pageBudget,
    dryRun: input.dryRun,
  });

  const counters: ArchiveRunCounters = {
    pages: 0,
    discovered: 0,
    rawStored: 0,
    normalised: 0,
    assetsQueued: 0,
    errors: 0,
  };

  if (run) {
    await updateSyncRun(run.id, {
      status: "running",
      startedAt: new Date().toISOString(),
    });
  }

  const checkpoint = await getCheckpoint(input.sourceId, streamKey);
  let cursor = checkpoint?.cursor_value ?? null;
  // SRU adapters use numeric page cursors
  let pageNum = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 1;
  let hasMore = false;
  let nextCursor: string | null = null;
  const allDocs: Document[] = [];

  try {
    while ((counters.pages ?? 0) < pageBudget) {
      const { page, documents } = await fetchPage({
        sourceId: input.sourceId,
        cursor,
        dateFrom: dateFrom ?? undefined,
        dateTo: input.dateTo,
        page: pageNum,
      });

      counters.pages = (counters.pages ?? 0) + 1;
      counters.discovered = (counters.discovered ?? 0) + page.records.length;
      counters.normalised = (counters.normalised ?? 0) + documents.length;
      allDocs.push(...documents);

      if (!input.dryRun && isArchivePipelineEnabled() && page.records.length > 0) {
        const stored = await persistRawRecords({
          sourceId: input.sourceId,
          syncRunId: run?.id,
          records: page.records.map((r) => ({
            ...r,
            rawHash: r.rawHash || hashPayload(r.payload),
          })),
        });
        counters.rawStored = (counters.rawStored ?? 0) + stored;
        // extract_text is enqueued in executeArchiveBackfill AFTER
        // persistDocumentsToSupabase so OEP/BWB resolve can find bm_documents.
      }

      hasMore = page.hasMore;
      nextCursor = page.nextCursor;
      cursor = page.nextCursor;
      if (page.nextCursor && /^\d+$/.test(page.nextCursor)) {
        pageNum = Number(page.nextCursor);
      } else {
        pageNum += 1;
      }

      // Commit checkpoint after raw persist for this page
      if (!input.dryRun) {
        await upsertCheckpoint({
          sourceId: input.sourceId,
          streamKey,
          cursorValue: nextCursor,
          watermark: page.watermark,
          windowFrom: dateFrom ?? null,
          windowTo: input.dateTo ?? null,
          status: hasMore ? "active" : "caught_up",
          metadata: {
            upstreamTotal: page.upstreamTotal,
            lastPageSize: page.records.length,
          },
        });
      }

      if (page.upstreamTotal != null) {
        counters.discovered = Math.max(
          counters.discovered ?? 0,
          page.upstreamTotal,
        );
        (counters as ArchiveRunCounters & { upstreamTotal?: number }).upstreamTotal =
          page.upstreamTotal;
      }

      if (!hasMore || page.records.length === 0) break;
    }

    if (run) {
      await updateSyncRun(run.id, {
        status: "completed",
        counters,
        finishedAt: new Date().toISOString(),
      });
    }

    return {
      ok: true,
      runId: run?.id ?? null,
      counters,
      hasMore,
      nextCursor,
      documents: allDocs,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backfill mislukt";
    counters.errors = (counters.errors ?? 0) + 1;
    if (run) {
      await updateSyncRun(run.id, {
        status: "failed",
        counters,
        errorClass: "runtime",
        errorMessage: message,
        finishedAt: new Date().toISOString(),
      });
    }
    return {
      ok: false,
      runId: run?.id ?? null,
      counters,
      hasMore: false,
      nextCursor: cursor,
      message,
      documents: allDocs,
    };
  }
}

/** Enqueue a backfill run without executing pages (for cron). */
export async function enqueueBackfillRun(input: BackfillJobInput): Promise<{
  ok: boolean;
  runId: string | null;
  message?: string;
}> {
  if (!isSourceBackfillEnabled(input.sourceId)) {
    return {
      ok: false,
      runId: null,
      message: `Backfill niet goedgekeurd/enabled voor ${input.sourceId}`,
    };
  }
  const run = await createSyncRun({
    sourceId: input.sourceId,
    runType: "backfill",
    streamKey: input.streamKey ?? "backfill",
    dateFrom: input.dateFrom ?? null,
    dateTo: input.dateTo ?? null,
    pageBudget: input.pageBudget ?? getWorkerPageBudget(input.sourceId),
    dryRun: input.dryRun,
  });
  if (!run) {
    return {
      ok: false,
      runId: null,
      message: "Kon sync run niet aanmaken (ARCHIVE_PIPELINE_ENABLED + service role?)",
    };
  }
  await enqueueOutbox("reconcile", {
    action: "process_backfill_run",
    runId: run.id,
    sourceId: input.sourceId,
  });
  return { ok: true, runId: run.id };
}
