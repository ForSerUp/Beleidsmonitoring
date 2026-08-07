import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import {
  buildDelegatedActsQuery,
  fetchCellarExtendedDocuments,
} from "@/lib/sources/eu/cellar-extended-sparql";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

export async function fetchDelegatedActsDocuments(options?: {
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
    source: "delegated_acts_register",
    queryBuilder: buildDelegatedActsQuery,
    dateFrom,
    limit: pageSize,
    offset,
    documentTypeOverride: "delegated_act" as EuDocumentType,
    organisation: "Europese Commissie",
  });

  const enriched = documents.map((doc) => ({
    ...doc,
    actId: doc.celexNumber ?? doc.externalId,
    legislativeStage: "delegated_acts" as const,
    euStatus: "in_progress" as const,
    metadata: {
      ...doc.metadata,
      accessMethod: "cellar_sparql_deleg",
      regdelPortalUrl: doc.celexNumber
        ? `https://webgate.ec.europa.eu/regdel/#/delegatedActs?lang=en`
        : null,
    },
  }));

  syncState.lastSync = new Date().toISOString();
  syncState.lastCount = enriched.length;
  syncState.lastError = null;
  return enriched;
}

export const delegatedActsRegisterAdapter: DocumentSourceAdapter = {
  id: "delegated_acts_register",
  name: EU_SOURCE_LABELS.delegated_acts_register,

  async fetchDocuments(params) {
    return fetchDelegatedActsDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchDelegatedActsDocuments({ page: 1 });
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
      (doc) => doc.source === "delegated_acts_register",
    ).length;
    return {
      id: "delegated_acts_register",
      name: EU_SOURCE_LABELS.delegated_acts_register,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Live via Cellar SPARQL (REG_DEL / DIR_DEL / DEC_DEL). Regdel-portal heeft geen publieke bulk-REST; CELEX/EUR-Lex-link waar beschikbaar.",
      syncFrequencyMinutes: 720,
      accessMethod: "cellar_sparql",
      reliability: "medium",
    };
  },
};
