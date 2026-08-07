import type { Document, DocumentSource, LegislativeDossier, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  EU_SOURCE_CONNECTION_NOTES,
  EU_SOURCE_LABELS,
  EU_SOURCE_URLS,
  EUROPEAN_SOURCES,
} from "@/lib/eu/constants";
import {
  getEuDocuments,
  getEuDossiers,
  setPendingDossierLinks,
  upsertEuDocuments,
  upsertEuDossiers,
} from "@/lib/eu/store";
import { deduplicateEuDocuments } from "@/lib/eu/dedup";
import { filterEuDocuments } from "@/lib/eu/ingestion";
import { processEuSyncDocuments } from "@/lib/eu/dossier-service";
import { recordEuSourceSyncStats } from "@/lib/eu/sync-stats";
import {
  resolveEuFetchPages,
  resolveEuSyncDateFrom,
  type EuSyncWindowOptions,
} from "@/lib/eu/history-config";
import { haveYourSayAdapter } from "@/lib/sources/eu/have-your-say";
import {
  cellarAdapter,
  eurLexAdapter,
  officialJournalAdapter,
} from "@/lib/sources/eu/cellar-adapters";
import { commissionWorkProgrammeAdapter } from "@/lib/sources/eu/commission-work-programme";
import { epLegislativeObservatoryAdapter } from "@/lib/sources/eu/ep-legislative-observatory";
import { epOpenDataAdapter } from "@/lib/sources/eu/ep-open-data";
import { councilRegisterAdapter } from "@/lib/sources/eu/council-register";
import { delegatedActsRegisterAdapter } from "@/lib/sources/eu/delegated-acts-register";
import { comitologyRegisterAdapter } from "@/lib/sources/eu/comitology-register";

export const LIVE_EU_ADAPTERS: DocumentSourceAdapter[] = [
  commissionWorkProgrammeAdapter,
  haveYourSayAdapter,
  eurLexAdapter,
  cellarAdapter,
  epLegislativeObservatoryAdapter,
  epOpenDataAdapter,
  councilRegisterAdapter,
  delegatedActsRegisterAdapter,
  comitologyRegisterAdapter,
  officialJournalAdapter,
];

const LIVE_EU_SOURCE_IDS = new Set(LIVE_EU_ADAPTERS.map((adapter) => adapter.id));

export const euSourceAdapters: DocumentSourceAdapter[] = EUROPEAN_SOURCES.map(
  (sourceId) => {
    const live = LIVE_EU_ADAPTERS.find((adapter) => adapter.id === sourceId);
    if (live) return live;

    const name = EU_SOURCE_LABELS[sourceId as keyof typeof EU_SOURCE_LABELS];
    return {
      id: sourceId,
      name,
      async fetchDocuments() {
        throw new Error(`${name} is niet beschikbaar in de adapterlijst.`);
      },
      async fetchDocumentById() {
        return null;
      },
      normalizeDocument(raw: unknown) {
        throw new Error(`${name}: normalisatie niet beschikbaar (${String(raw)})`);
      },
      async getLastSyncTimestamp() {
        return null;
      },
      getStatus(): SourceSyncStatus {
        return {
          id: sourceId,
          name,
          status: "not_connected",
          lastSyncedAt: null,
          documentCount: 0,
          errorMessage: null,
          enabled: false,
          monitoringArea: "EU",
          connectionNote:
            EU_SOURCE_CONNECTION_NOTES[sourceId as keyof typeof EU_SOURCE_CONNECTION_NOTES],
        };
      },
    };
  },
);

export function getEuAdapter(
  id: DocumentSource,
): DocumentSourceAdapter | undefined {
  return euSourceAdapters.find((adapter) => adapter.id === id);
}

export function isLiveEuSource(id: DocumentSource): boolean {
  return LIVE_EU_SOURCE_IDS.has(id);
}

export function getAllEuSourceStatuses(): SourceSyncStatus[] {
  return euSourceAdapters.map((adapter) => {
    const status = adapter.getStatus();
    const url = EU_SOURCE_URLS[adapter.id as keyof typeof EU_SOURCE_URLS];
    return {
      ...status,
      enabled: isLiveEuSource(adapter.id),
      connectionNote:
        status.connectionNote ?? (url ? `Documentatie: ${url}` : null),
    };
  });
}

export interface EuSyncResult {
  sourceId: DocumentSource;
  imported: number;
  documents: Document[];
  dossiers: LegislativeDossier[];
  status: SourceSyncStatus;
  ingestion?: {
    fetched: number;
    accepted: number;
    rejected: number;
    duplicates: number;
    linkedToDossier: number;
    dossiersCreated: number;
    pendingReview: number;
  };
}

async function fetchAdapterPages(
  adapter: DocumentSourceAdapter,
  options?: EuSyncWindowOptions,
): Promise<Document[]> {
  // Mirror NL interactive sync: multi-page by default; incremental `since` stays 1 page.
  const maxPages = resolveEuFetchPages(options);
  const dateFrom = resolveEuSyncDateFrom(options);
  const all: Document[] = [];

  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await adapter.fetchDocuments({
      ...options,
      page,
      dateFrom,
    });
    all.push(...batch);
    // Empty / short page is a weak end signal (same idea as NL batch < 100).
    if (batch.length === 0) break;
    if (batch.length < 15 && page < maxPages) break;
  }

  return all;
}

export async function syncEuSource(
  sourceId: DocumentSource,
  options?: EuSyncWindowOptions,
): Promise<EuSyncResult> {
  const adapter = getEuAdapter(sourceId);
  if (!adapter) {
    throw new Error(`Onbekende Europese bron: ${sourceId}`);
  }
  if (!isLiveEuSource(sourceId)) {
    throw new Error(
      adapter.getStatus().connectionNote ??
        "Deze Europese bron is nog niet gekoppeld.",
    );
  }

  const fetched = await fetchAdapterPages(adapter, options);

  const { accepted, rejected } = filterEuDocuments(fetched);
  const existingDocuments = getEuDocuments();
  const { toUpsert, duplicates } = deduplicateEuDocuments(
    accepted,
    existingDocuments,
  );

  const processed = processEuSyncDocuments(
    toUpsert,
    existingDocuments,
    getEuDossiers(),
  );

  const imported = upsertEuDocuments(processed.documents);
  upsertEuDossiers(processed.dossiers);
  setPendingDossierLinks(processed.pendingLinks);

  const oldestAccepted =
    processed.documents.map((doc) => doc.publishedAt).sort()[0] ?? null;

  recordEuSourceSyncStats(sourceId, {
    fetched: fetched.length,
    accepted: accepted.length,
    rejected: rejected.length,
    duplicates: duplicates.length,
    linkedToDossier: processed.documentsLinked,
    dossiersCreated: processed.dossiersCreated,
    pendingReview: processed.pendingLinks.length,
    oldestAccepted,
  });

  return {
    sourceId,
    imported,
    documents: processed.documents,
    dossiers: processed.dossiers,
    status: adapter.getStatus(),
    ingestion: {
      fetched: fetched.length,
      accepted: accepted.length,
      rejected: rejected.length,
      duplicates: duplicates.length,
      linkedToDossier: processed.documentsLinked,
      dossiersCreated: processed.dossiersCreated,
      pendingReview: processed.pendingLinks.length,
    },
  };
}

export async function syncAllEuSources(
  options?: EuSyncWindowOptions,
): Promise<EuSyncResult[]> {
  // Per-source try/catch: one failing adapter never aborts the remaining set.
  // Sync is idempotent via filter → dedup → upsert on stable external ids.
  const results: EuSyncResult[] = [];
  for (const adapter of LIVE_EU_ADAPTERS) {
    try {
      results.push(await syncEuSource(adapter.id, options));
    } catch (error) {
      results.push({
        sourceId: adapter.id,
        imported: 0,
        documents: [],
        dossiers: [],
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

export const LIVE_EU_SOURCE_ID_LIST = [...LIVE_EU_SOURCE_IDS] as DocumentSource[];
