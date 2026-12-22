import type { Document } from "@/lib/types";
import {
  documentsToSourcePage,
  getAdapter,
  syncSource,
} from "@/lib/sources/adapters";
import {
  fetchDocumentsIncremental,
  getSyncFeedCursorInfo,
} from "@/lib/sources/tweede-kamer-syncfeed";
import { listWetgevingskalenderPage } from "@/lib/sources/wetgevingskalender";
import { listCvdrPage } from "@/lib/sources/cvdr";
import { listOriPage } from "@/lib/sources/open-raadsinformatie";
import {
  runBackfillBatch,
  documentNeedsTextExtract,
  type BackfillJobInput,
} from "@/lib/archive/jobs/backfill";
import { processExtractOutbox } from "@/lib/archive/jobs/extract-text";
import { runReconcile } from "@/lib/archive/jobs/reconcile";
import {
  getCronExtractLimit,
  getWorkerPageBudget,
  isArchivePipelineEnabled,
} from "@/lib/archive/config";
import { rehydrateSourceFromRaw } from "@/lib/archive/jobs/rehydrate-raw";
import { hashPayload } from "@/lib/archive/hash";
import type { SourcePage } from "@/lib/archive/types";
import { upsertDocuments } from "@/lib/data/store";
import { persistDocumentsToSupabase } from "@/lib/supabase/sync-documents";
import { canPersistToSupabase } from "@/lib/archive/persist-policy";
import {
  enqueueExtractText,
  persistDocumentVersionWithIdentifiers,
  updateSyncRun,
} from "@/lib/archive/persist";
import { extractNlIdentifiers } from "@/lib/sources/nl-dedup";

async function fetchPageForSource(args: {
  sourceId: string;
  cursor: string | null;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
}): Promise<{ page: SourcePage; documents: Document[] }> {
  const pageNum =
    args.page ??
    (args.cursor && /^\d+$/.test(args.cursor) ? Number(args.cursor) : 1);

  if (args.sourceId === "wetgevingskalender") {
    return listWetgevingskalenderPage({
      page: pageNum,
      since: args.dateFrom,
    });
  }
  if (args.sourceId === "cvdr") {
    return listCvdrPage({ page: pageNum, since: args.dateFrom });
  }
  if (args.sourceId === "open_raadsinformatie") {
    return listOriPage({ page: pageNum, since: args.dateFrom });
  }

  // Dated/windowed TK backfill uses OData (falls through). SyncFeed is for
  // incremental catch-up without an explicit date window.
  if (args.sourceId === "tweede_kamer" && !args.dateFrom && !args.dateTo) {
    const result = await fetchDocumentsIncremental({
      maxPages: 1,
    });
    const cursorInfo = getSyncFeedCursorInfo();
    const records = result.documents.map((doc) => ({
      externalId: doc.externalId,
      rawHash: hashPayload({
        id: doc.id,
        modifiedAt: doc.modifiedAt,
        title: doc.title,
      }),
      payload: {
        id: doc.id,
        externalId: doc.externalId,
        title: doc.title,
        modifiedAt: doc.modifiedAt,
        metadata: doc.metadata,
      },
      publishedAt: doc.publishedAt,
      modifiedAt: doc.modifiedAt,
      sourceUrl: doc.sourceUrl,
      title: doc.title,
    }));
    return {
      page: {
        records,
        nextCursor: cursorInfo?.caughtUp ? null : (cursorInfo?.skiptoken ?? null),
        upstreamTotal: null,
        hasMore: !cursorInfo?.caughtUp,
        watermark: cursorInfo?.updatedAt ?? null,
      },
      documents: result.documents,
    };
  }

  const adapter = getAdapter(args.sourceId as Document["source"]);
  if (!adapter) {
    return {
      page: {
        records: [],
        nextCursor: null,
        upstreamTotal: null,
        hasMore: false,
        watermark: null,
      },
      documents: [],
    };
  }

  const documents = await adapter.fetchDocuments({
    page: pageNum,
    since: args.dateFrom,
    dateFrom: args.dateFrom,
    dateTo: args.dateTo,
  });
  const upstream =
    typeof adapter.getStatus().documentCount === "number" &&
    adapter.getStatus().documentCount > documents.length
      ? adapter.getStatus().documentCount
      : null;
  return {
    page: documentsToSourcePage(documents, pageNum, upstream),
    documents,
  };
}

export async function executeArchiveBackfill(
  input: BackfillJobInput,
): Promise<{
  ok: boolean;
  runId: string | null;
  counters: Record<string, number | undefined>;
  hasMore: boolean;
  nextCursor: string | null;
  message?: string;
  imported: number;
  windowTooLarge?: { upstreamTotal: number; limit: number };
}> {
  // Archive runs queue extraction for every fetched document, so they must be
  // able to store those documents first. Demo mode or a missing service key
  // used to skip the store silently while queueing and advancing anyway.
  if (!input.dryRun && isArchivePipelineEnabled() && !canPersistToSupabase()) {
    return {
      ok: false,
      runId: null,
      counters: {},
      hasMore: false,
      nextCursor: null,
      message:
        "Archiefpijplijn staat aan, maar documenten kunnen niet worden opgeslagen (demomodus aan of geen SUPABASE_SERVICE_ROLE_KEY). Er is niets opgehaald.",
      imported: 0,
    };
  }

  const result = await runBackfillBatch(input, fetchPageForSource);
  let imported = 0;
  const counters = { ...result.counters };

  if (result.documents.length > 0) {
    // Count batch size for ops logs — in-memory upsertDocuments() only
    // counts brand-new ids and under-reports on overlapping/re-run pages.
    imported = result.documents.length;
    upsertDocuments(result.documents);
    // Archive/service-role jobs must persist even when NEXT_PUBLIC_SKIP_AUTH
    // skips cookie-session UI sync (guest localStorage catalog).
    if (canPersistToSupabase()) {
      const persist = await persistDocumentsToSupabase(result.documents);
      if (!persist.ok) {
        return {
          ok: false,
          runId: result.runId,
          counters,
          hasMore: result.hasMore,
          nextCursor: result.nextCursor,
          message: persist.error ?? "Persist naar bm_documents mislukt",
          imported,
        };
      }

      // Dual-write archive version + NL identifier cross-walk (best-effort).
      if (!input.dryRun && isArchivePipelineEnabled()) {
        const dualWriteConcurrency = 8;
        for (let i = 0; i < result.documents.length; i += dualWriteConcurrency) {
          const slice = result.documents.slice(i, i + dualWriteConcurrency);
          await Promise.all(
            slice.map(async (doc) => {
              const documentId =
                persist.documentIdBySourceKey?.get(
                  `${doc.source}:${doc.externalId}`,
                ) ?? null;
              const identifiers = extractNlIdentifiers({
                externalId: doc.externalId,
                title: doc.title,
                sourceUrl: doc.sourceUrl,
                source: doc.source,
                metadata: doc.metadata,
              });
              await persistDocumentVersionWithIdentifiers({
                documentId,
                sourceId: doc.source,
                externalId: doc.externalId,
                title: doc.title,
                summary: doc.summary,
                publishedAt: doc.publishedAt,
                modifiedAt: doc.modifiedAt,
                sourceUrl: doc.sourceUrl,
                normalised: {
                  documentType: doc.documentType,
                  organisation: doc.organisation,
                },
                identifiers,
              });
            }),
          );
        }
      }
    }

    // Enqueue extract AFTER document persist so OEP/BWB resolve via bm_documents
    // does not race (tweede_kamer resolves via OData and is less sensitive).
    if (!input.dryRun && isArchivePipelineEnabled()) {
      const queued = await enqueueExtractText(
        result.documents
          .filter((doc) => documentNeedsTextExtract(doc))
          .map((doc) => ({
            documentId: doc.id,
            externalId: doc.externalId,
            sourceId: doc.source,
          })),
      );
      if (queued.error) {
        if (result.runId) {
          await updateSyncRun(result.runId, { status: "failed", errorMessage: queued.error });
        }
        return {
          ok: false,
          runId: result.runId,
          counters,
          hasMore: result.hasMore,
          nextCursor: result.nextCursor,
          message: queued.error,
          imported,
        };
      }
      const assetsQueued = queued.ids.length;
      counters.assetsQueued = (counters.assetsQueued ?? 0) + assetsQueued;
      if (result.runId && assetsQueued > 0) {
        await updateSyncRun(result.runId, { counters });
      }
    }
  }

  // Documents are stored and queued: only now may the checkpoint move on.
  await result.commitCheckpoint?.();

  return {
    ok: result.ok,
    runId: result.runId,
    counters,
    hasMore: result.hasMore,
    nextCursor: result.nextCursor,
    message: result.message,
    imported,
    windowTooLarge: result.windowTooLarge,
  };
}

/** NL sources synced incrementally on each cron tick (bounded batches). */
const NL_INCREMENTAL_SOURCES = [
  "tweede_kamer",
  "officiele_bekendmakingen",
  "bwb",
  "rijksoverheid",
  "internetconsultatie",
  "wetgevingskalender",
  "cvdr",
] as const;

/** Cron-safe: one bounded incremental batch per NL source + extract outbox. */
export async function enqueueDailyArchiveWork(): Promise<{
  incremental: Array<{
    sourceId: string;
    ok: boolean;
    imported: number;
    hasMore: boolean;
    message?: string;
  }>;
  extract?: { processed: number; extracted: number; failed: number; skipped?: number };
}> {
  // The daily-sync route stops at 300 s and still runs the product and EU
  // sync after this; extraction may start new documents until this deadline.
  const extractDeadline = Date.now() + 150_000;
  const incremental = [];
  for (const sourceId of NL_INCREMENTAL_SOURCES) {
    const result = await executeArchiveBackfill({
      sourceId,
      pageBudget: getWorkerPageBudget(sourceId),
      mode: "incremental",
    });
    incremental.push({
      sourceId,
      ok: result.ok,
      imported: result.imported,
      hasMore: result.hasMore,
      message: result.message,
    });
  }
  const extract = await processExtractOutbox({
    limit: getCronExtractLimit(),
    deadline: extractDeadline,
  });
  return { incremental, extract };
}

export async function executeRawRehydrate(input: {
  sourceId: string;
  batchSize?: number;
  offset?: number;
}) {
  return rehydrateSourceFromRaw(input);
}

export async function runSourceReconcile(sourceId: string) {
  return runReconcile(sourceId);
}

/** Fallback interactive sync still available when archive flags are off. */
export { syncSource };
