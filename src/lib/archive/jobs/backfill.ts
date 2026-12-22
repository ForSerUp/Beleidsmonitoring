import {
  createSyncRun,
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
  /**
   * Save the checkpoint for the pages this batch fetched. The caller runs it
   * only after it stored and queued `documents`, so a process that dies or a
   * step that fails before then leaves the checkpoint where it was and a
   * retry fetches those pages again.
   */
  commitCheckpoint?: () => Promise<void>;
  /** Set when the window holds more records than the source can page through. */
  windowTooLarge?: { upstreamTotal: number; limit: number };
};

/**
 * KOOP SRU (repository.overheid.nl, zoekservice.overheid.nl) refuses any
 * record past number 10,000 of a result set (HTTP 504, measured Dec 2026).
 * A window above this can never be completed and must be split.
 */
export const SRU_WINDOW_LIMITS: Record<string, number> = {
  officiele_bekendmakingen: 10_000,
  bwb: 10_000,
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
  // The prefix names the query shape; bump it whenever a source's windowed
  // query changes, because a stored page cursor points into the old result
  // set. `backfill-b3` = OEP limited to w.publicatienaam and BWB bounded by
  // dateTo. Older `backfill:` / `backfill-b2:` checkpoints are preserved, not
  // deleted, and never reused.
  const streamKey =
    input.streamKey ??
    (mode === "backfill" && (input.dateFrom || input.dateTo)
      ? `backfill-b3:${input.dateFrom ?? ""}:${input.dateTo ?? ""}`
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
  let pendingCheckpoint: Parameters<typeof upsertCheckpoint>[0] | null = null;
  const commitCheckpoint = async () => {
    if (input.dryRun || !pendingCheckpoint) return;
    await upsertCheckpoint(pendingCheckpoint);
  };
  const windowLimit = SRU_WINDOW_LIMITS[input.sourceId];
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

      if (windowLimit && page.upstreamTotal != null && page.upstreamTotal > windowLimit) {
        if (run) {
          await updateSyncRun(run.id, {
            status: "failed",
            counters,
            errorClass: "window_too_large",
            errorMessage: `venster ${dateFrom ?? ""}..${input.dateTo ?? ""} heeft ${page.upstreamTotal} records; de bron levert er hooguit ${windowLimit}`,
            finishedAt: new Date().toISOString(),
          });
        }
        return {
          ok: false,
          runId: run?.id ?? null,
          counters,
          hasMore: false,
          nextCursor: cursor,
          message: `Venster te groot: ${page.upstreamTotal} records, de bron levert er hooguit ${windowLimit}. Splits het venster.`,
          documents: [],
          windowTooLarge: { upstreamTotal: page.upstreamTotal, limit: windowLimit },
        };
      }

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

      // Saved by the caller via commitCheckpoint once documents are stored.
      pendingCheckpoint = {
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
      };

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
      commitCheckpoint,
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
      commitCheckpoint,
    };
  }
}
