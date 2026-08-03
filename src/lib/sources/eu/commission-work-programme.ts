import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import { toIsoDate } from "@/lib/sources/normalize";
import {
  buildCwpQuery,
  fetchCellarExtendedDocuments,
} from "@/lib/sources/eu/cellar-extended-sparql";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

export async function fetchCommissionWorkProgrammeDocuments(options?: {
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
    source: "commission_work_programme",
    queryBuilder: buildCwpQuery,
    dateFrom,
    limit: pageSize,
    offset,
    documentTypeOverride: "cwp_initiative",
    organisation: "Europese Commissie",
  });

  syncState.lastSync = new Date().toISOString();
  syncState.lastCount = documents.length;
  syncState.lastError = null;
  return documents;
}

export const commissionWorkProgrammeAdapter: DocumentSourceAdapter = {
  id: "commission_work_programme",
  name: EU_SOURCE_LABELS.commission_work_programme,

  async fetchDocuments(params) {
    return fetchCommissionWorkProgrammeDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchCommissionWorkProgrammeDocuments({ page: 1 });
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    const row = raw as Document;
    return {
      ...row,
      documentType: "cwp_initiative" as EuDocumentType,
      publishedAt: toIsoDate(row.publishedAt),
    };
  },

  async getLastSyncTimestamp() {
    return syncState.lastSync;
  },

  getStatus() {
    const localCount = getEuDocuments().filter(
      (doc) => doc.source === "commission_work_programme",
    ).length;
    return {
      id: "commission_work_programme",
      name: EU_SOURCE_LABELS.commission_work_programme,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Live via Cellar SPARQL (COM/ANN met ‘work programme’ in titel). Betrouwbaar vanaf ~2020; geen aparte CWP bulk-API.",
      syncFrequencyMinutes: 1440,
      accessMethod: "cellar_sparql",
      reliability: "medium",
    };
  },
};
