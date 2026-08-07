import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import {
  buildCouncilNoteQuery,
  fetchCellarExtendedDocuments,
} from "@/lib/sources/eu/cellar-extended-sparql";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

const PROXY_NOTE =
  "Proxy (niet het officiële Raad-register): Cellar NOTE-werken. Consilium-register/SPARQL blokkeert server-toegang — geen volledige primaire coverage.";

export async function fetchCouncilRegisterDocuments(options?: {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  page?: number;
}): Promise<Document[]> {
  try {
    const dateFrom = resolveEuSyncDateFrom(options);
    const page = options?.page ?? 1;
    const pageSize = 50;
    const offset = (page - 1) * pageSize;

    const documents = await fetchCellarExtendedDocuments({
      source: "council_register",
      queryBuilder: buildCouncilNoteQuery,
      dateFrom,
      limit: pageSize,
      offset,
      documentTypeOverride: "council_document" as EuDocumentType,
      organisation: "Raad van de Europese Unie",
    });

    const enriched = documents.map((doc) => ({
      ...doc,
      councilDocumentNumber: doc.celexNumber ?? doc.externalId,
      legislativeStage: "council" as const,
      accessStatus: "metadata_only" as const,
      euStatus: "metadata_only" as const,
      metadata: {
        ...doc.metadata,
        accessMethod: "cellar_sparql_note_proxy",
        coverageScope: "proxy",
        reliabilityNote: PROXY_NOTE,
      },
    }));

    syncState.lastSync = new Date().toISOString();
    syncState.lastCount = enriched.length;
    syncState.lastError = null;
    return enriched;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Council proxy sync mislukt";
    syncState.lastError = message;
    throw error;
  }
}

export const councilRegisterAdapter: DocumentSourceAdapter = {
  id: "council_register",
  name: EU_SOURCE_LABELS.council_register,

  async fetchDocuments(params) {
    return fetchCouncilRegisterDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchCouncilRegisterDocuments({ page: 1 });
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    return raw as Document;
  },

  async getLastSyncTimestamp() {
    return syncState.lastSync;
  },

  getStatus() {
    const localCount = getEuDocuments().filter(
      (doc) => doc.source === "council_register",
    ).length;
    return {
      id: "council_register",
      name: EU_SOURCE_LABELS.council_register,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote: PROXY_NOTE,
      syncFrequencyMinutes: 720,
      accessMethod: "cellar_sparql_note_proxy",
      reliability: "partial",
    };
  },
};
