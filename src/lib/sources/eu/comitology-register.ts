import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import {
  buildComitologyQuery,
  fetchCellarExtendedDocuments,
} from "@/lib/sources/eu/cellar-extended-sparql";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

export async function fetchComitologyDocuments(options?: {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  page?: number;
}): Promise<Document[]> {
  const dateFrom = resolveEuSyncDateFrom(options);
  const page = options?.page ?? 1;
  const pageSize = 50;
  const offset = (page - 1) * pageSize;

  const documents = await fetchCellarExtendedDocuments({
    source: "comitology_register",
    queryBuilder: buildComitologyQuery,
    dateFrom,
    limit: pageSize,
    offset,
    documentTypeOverride: "comitology_document" as EuDocumentType,
    organisation: "Europese Commissie",
  });

  const enriched = documents.map((doc) => ({
    ...doc,
    actId: doc.celexNumber ?? doc.externalId,
    legislativeStage: "implementing_acts" as const,
    euStatus: "in_progress" as const,
    metadata: {
      ...doc.metadata,
      accessMethod: "cellar_sparql_impl",
      comitologyPortalUrl: "https://comitology-register.ec.europa.eu/",
      reliabilityNote:
        "Comitology-portaal heeft geen stabiele bulk-API; IMPL-werken via Cellar als proxy.",
    },
  }));

  syncState.lastSync = new Date().toISOString();
  syncState.lastCount = enriched.length;
  syncState.lastError = null;
  return enriched;
}

export const comitologyRegisterAdapter: DocumentSourceAdapter = {
  id: "comitology_register",
  name: EU_SOURCE_LABELS.comitology_register,

  async fetchDocuments(params) {
    return fetchComitologyDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchComitologyDocuments({ page: 1 });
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
      (doc) => doc.source === "comitology_register",
    ).length;
    return {
      id: "comitology_register",
      name: EU_SOURCE_LABELS.comitology_register,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Gedeeltelijk live: Cellar SPARQL (IMPL resource types). Comitology-register zelf heeft geen open bulk-endpoint.",
      syncFrequencyMinutes: 720,
      accessMethod: "cellar_sparql_impl_proxy",
      reliability: "partial",
    };
  },
};
