import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { tweedeKamerAdapter, reportExternalSync, reportExternalSyncError } from "@/lib/sources/tweede-kamer";
import {
  fetchDocumentsIncremental,
  getSyncFeedCursorInfo,
} from "@/lib/sources/tweede-kamer-syncfeed";
import {
  eersteKamerAdapter,
  officieleBekendmakingenAdapter,
} from "@/lib/sources/officiele-bekendmakingen";
import { internetconsultatieAdapter } from "@/lib/sources/internetconsultatie";
import { rijksoverheidAdapter } from "@/lib/sources/rijksoverheid";
import { bwbAdapter } from "@/lib/sources/bwb";
import { wetgevingskalenderAdapter } from "@/lib/sources/wetgevingskalender";
import { cvdrAdapter } from "@/lib/sources/cvdr";
import { openRaadsinformatieAdapter } from "@/lib/sources/open-raadsinformatie";
import { getDocuments, upsertDocuments } from "@/lib/data/store";
import {
  getInteractiveMaxPages,
  isSourceAdapterEnabled,
  resolveSinceDate,
} from "@/lib/archive/config";
import { enrichDocumentsPreview } from "@/lib/archive/jobs/extract-text";
import { hashPayload } from "@/lib/archive/hash";
import type { SourcePage } from "@/lib/archive/types";

export const sourceAdapters: DocumentSourceAdapter[] = [
  tweedeKamerAdapter,
  eersteKamerAdapter,
  officieleBekendmakingenAdapter,
  internetconsultatieAdapter,
  rijksoverheidAdapter,
  bwbAdapter,
  wetgevingskalenderAdapter,
  cvdrAdapter,
  openRaadsinformatieAdapter,
];

export const SOURCE_ADAPTERS = sourceAdapters;

export {
  tweedeKamerAdapter,
  eersteKamerAdapter,
  officieleBekendmakingenAdapter,
  internetconsultatieAdapter,
  rijksoverheidAdapter,
  bwbAdapter,
  wetgevingskalenderAdapter,
  cvdrAdapter,
  openRaadsinformatieAdapter,
};

export function getAdapter(
  id: DocumentSource,
): DocumentSourceAdapter | undefined {
  return sourceAdapters.find((adapter) => adapter.id === id);
}

export function getSourceAdapter(
  id: DocumentSource,
): DocumentSourceAdapter | undefined {
  return getAdapter(id);
}

export { getSyncFeedCursorInfo };

function adapterEnabled(adapter: DocumentSourceAdapter): boolean {
  if (adapter.id === "wetgevingskalender") {
    return isSourceAdapterEnabled(
      adapter.id,
      "SOURCE_WETGEVINGSKALENDER_ENABLED",
      true,
    );
  }
  if (adapter.id === "cvdr") {
    return isSourceAdapterEnabled(adapter.id, "SOURCE_CVDR_ENABLED", true);
  }
  if (adapter.id === "open_raadsinformatie") {
    return isSourceAdapterEnabled(adapter.id, "SOURCE_ORI_ENABLED", false);
  }
  return true;
}

export function getAllSourceStatuses(): SourceSyncStatus[] {
  const docs = getDocuments();
  return sourceAdapters.map((adapter) => {
    const status = adapter.getStatus();
    const localCount = docs.filter((doc) => doc.source === adapter.id).length;
    const enabled = adapterEnabled(adapter);
    return {
      ...status,
      documentCount: Math.max(status.documentCount, localCount),
      enabled,
      status: enabled ? status.status : "disabled",
      monitoringArea: "NL",
    };
  });
}

export interface SyncResult {
  sourceId: DocumentSource;
  imported: number;
  documents: Document[];
  status: SourceSyncStatus;
}

export type SyncSourceOptions = {
  dateFrom?: string;
  since?: string;
  page?: number;
  historical?: boolean;
};

/**
 * Build a SourcePage from a legacy adapter batch (for backfill jobs).
 * hasMore uses upstream total when the adapter reported it via getStatus, else batch size.
 */
export function documentsToSourcePage(
  documents: Document[],
  page: number,
  upstreamTotal: number | null,
): SourcePage {
  const pageSize = 100;
  const records = documents.map((doc) => ({
    externalId: doc.externalId,
    rawHash: hashPayload({
      id: doc.id,
      externalId: doc.externalId,
      modifiedAt: doc.modifiedAt,
      title: doc.title,
    }),
    payload: {
      id: doc.id,
      externalId: doc.externalId,
      title: doc.title,
      sourceUrl: doc.sourceUrl,
      publishedAt: doc.publishedAt,
      modifiedAt: doc.modifiedAt,
      metadata: doc.metadata,
    },
    publishedAt: doc.publishedAt,
    modifiedAt: doc.modifiedAt,
    sourceUrl: doc.sourceUrl,
    title: doc.title,
  }));
  const hasMore =
    upstreamTotal != null
      ? page * pageSize < upstreamTotal
      : documents.length >= pageSize;
  return {
    records,
    nextCursor: hasMore ? String(page + 1) : null,
    upstreamTotal,
    hasMore,
    watermark: documents[0]?.modifiedAt?.slice(0, 10) ?? null,
  };
}

export async function syncSource(
  sourceId: DocumentSource,
  options?: SyncSourceOptions,
): Promise<SyncResult> {
  if (sourceId === "demo") {
    return {
      sourceId,
      imported: getDocuments().filter((d) => d.source === "demo").length,
      documents: [],
      status: {
        id: "demo",
        name: "Demonstratiedata",
        status: "ok",
        lastSyncedAt: new Date().toISOString(),
        documentCount: getDocuments().length,
        errorMessage: null,
        enabled: true,
      },
    };
  }

  const adapter = getAdapter(sourceId);
  if (adapter && !adapterEnabled(adapter)) {
    return {
      sourceId,
      imported: 0,
      documents: [],
      status: {
        ...adapter.getStatus(),
        status: "disabled",
        enabled: false,
      },
    };
  }

  const since = resolveSinceDate(sourceId, options);

  if (sourceId === "tweede_kamer") {
    try {
      const result = await fetchDocumentsIncremental();
      reportExternalSync(
        result.documents.length,
        result.cursor.updatedAt,
      );
      const enriched = await enrichDocumentsPreview(result.documents);
      const imported = upsertDocuments(enriched);
      return {
        sourceId,
        imported,
        documents: enriched,
        status: tweedeKamerAdapter.getStatus(),
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "SyncFeed-fout";
      console.warn(
        `Tweede Kamer SyncFeed incrementeel mislukt (${message}); terugvallen op OData.`,
      );
      reportExternalSyncError(message);
    }
  }

  if (!adapter) {
    throw new Error(`Onbekende bron: ${sourceId}`);
  }

  const collected: Document[] = [];
  const startPage = options?.page ?? 1;
  const maxPages = getInteractiveMaxPages(sourceId);
  for (let page = startPage; page < startPage + maxPages; page++) {
    const batch = await adapter.fetchDocuments({
      dateFrom: options?.dateFrom ?? since,
      since,
      page,
      historical: options?.historical,
    });
    collected.push(...batch);
    // Partial/empty page is a weak end signal; backfill jobs use upstream totals.
    if (batch.length < 100) break;
  }

  const enrichedDocuments =
    sourceId === "tweede_kamer"
      ? await enrichDocumentsPreview(collected)
      : collected;
  const imported = upsertDocuments(enrichedDocuments);

  return {
    sourceId,
    imported,
    documents: enrichedDocuments,
    status: adapter.getStatus(),
  };
}

export async function syncAllSources(
  options?: SyncSourceOptions,
): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const adapter of sourceAdapters) {
    if (!adapterEnabled(adapter)) continue;
    try {
      results.push(await syncSource(adapter.id, options));
    } catch (error) {
      results.push({
        sourceId: adapter.id,
        imported: 0,
        documents: [],
        status: {
          ...adapter.getStatus(),
          status: "error",
          errorMessage:
            error instanceof Error ? error.message : "Sync mislukt",
        },
      });
    }
  }
  return results;
}
