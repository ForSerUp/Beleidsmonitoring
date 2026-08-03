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
  type BackfillJobInput,
} from "@/lib/archive/jobs/backfill";
import { processExtractOutbox } from "@/lib/archive/jobs/extract-text";
import { runReconcile } from "@/lib/archive/jobs/reconcile";
import { getWorkerPageBudget } from "@/lib/archive/config";
import { hashPayload } from "@/lib/archive/hash";
import type { SourcePage } from "@/lib/archive/types";
import { upsertDocuments } from "@/lib/data/store";
import { persistDocumentsToSupabase } from "@/lib/supabase/sync-documents";
import { canPersistToSupabase } from "@/lib/archive/persist-policy";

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
}> {
  const result = await runBackfillBatch(input, fetchPageForSource);
  let imported = 0;
  if (result.documents.length > 0) {
    imported = upsertDocuments(result.documents);
    // Archive/service-role jobs must persist even when NEXT_PUBLIC_SKIP_AUTH
    // skips cookie-session UI sync (guest localStorage catalog).
    if (canPersistToSupabase()) {
      await persistDocumentsToSupabase(result.documents);
    }
  }
  return {
    ok: result.ok,
    runId: result.runId,
    counters: result.counters,
    hasMore: result.hasMore,
    nextCursor: result.nextCursor,
    message: result.message,
    imported,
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
  extract?: { processed: number; extracted: number; failed: number };
}> {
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
  const extract = await processExtractOutbox({ limit: 50 });
  return { incremental, extract };
}

export async function runSourceReconcile(sourceId: string) {
  return runReconcile(sourceId);
}

/** Fallback interactive sync still available when archive flags are off. */
export { syncSource };
