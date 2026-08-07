import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import {
  resolveEuSyncDateFrom,
  yearsInEuSyncWindow,
} from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import { toIsoDate } from "@/lib/sources/normalize";
import {
  epProcedureUrl,
  extractProcedureIdFromEpRow,
  formatEpProcedureId,
  fetchEpOpenData,
  mapEpProcessTypeToProcedureType,
  type EpOpenDataRow,
} from "@/lib/sources/eu/ep-open-data-client";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

const EP_PROCEDURE_PAGE_SIZE = 50;

function normalizeProcedure(row: EpOpenDataRow): Document {
  // Prefer API label (`2026/2080(DEC)`) / formatted process_id — never concatenate
  // hyphenated process_id + type (`2026-2080(DEC)`), which 404s on OEIL.
  const procedureId =
    extractProcedureIdFromEpRow(row) ??
    (row.process_id
      ? formatEpProcedureId(row.process_id, row.process_type)
      : null) ??
    (typeof row.label === "string" ? row.label.trim() : "unknown");
  const externalId = row.process_id ?? row.identifier ?? row.id ?? procedureId;
  const titleEn =
    typeof row.label === "string" && row.label.trim()
      ? row.label.trim()
      : procedureId;
  const publishedAt = toIsoDate(new Date().toISOString());
  const oeilUrl = epProcedureUrl(procedureId, row.process_type);

  return {
    id: `ep-obs-${String(externalId).replace(/\//g, "-")}`,
    externalId: String(externalId),
    source: "ep_legislative_observatory",
    title: titleEn,
    titleEn,
    titleNl: null,
    documentType: "legislative_resolution" as EuDocumentType,
    publishedAt,
    modifiedAt: publishedAt,
    organisation: "Europees Parlement",
    author: "EP Legislative Observatory",
    summary: `Procedure ${procedureId} — metadata via EP Open Data (procedure register).`,
    bodyText: [titleEn, row.process_type, row.id].filter(Boolean).join(". "),
    sourceUrl: oeilUrl,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      processType: row.process_type ?? null,
      epProcedureUri: row.id ?? null,
      epProcedureId: procedureId,
      liveSource: true,
      accessMethod: "ep_open_data_procedures",
      metadataOnly: true,
      htmlUrl: oeilUrl,
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    procedureId,
    legislativeStage: "european_parliament",
    procedureType: mapEpProcessTypeToProcedureType(row.process_type, procedureId),
    accessStatus: "metadata_only",
    euStatus: "metadata_only",
  };
}

export async function fetchEpObservatoryDocuments(options?: {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  page?: number;
}): Promise<Document[]> {
  try {
    const dateFrom = resolveEuSyncDateFrom(options);
    const years = yearsInEuSyncWindow(dateFrom);
    const page = options?.page ?? 1;
    const limit = EP_PROCEDURE_PAGE_SIZE;
    const offset = (page - 1) * limit;

    const seen = new Set<string>();
    const documents: Document[] = [];

    for (const year of years) {
      const rows = await fetchEpOpenData("procedures", {
        year,
        limit,
        offset,
      });
      for (const row of rows) {
        if (!row.process_id && !row.label) continue;
        const key = String(row.process_id ?? row.identifier ?? row.id ?? row.label);
        if (seen.has(key)) continue;
        seen.add(key);
        documents.push(normalizeProcedure(row));
      }
    }

    syncState.lastSync = new Date().toISOString();
    syncState.lastCount = documents.length;
    syncState.lastError = null;
    return documents;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "EP Legislative Observatory sync mislukt";
    syncState.lastError = message;
    throw error instanceof Error ? error : new Error(message);
  }
}

export const epLegislativeObservatoryAdapter: DocumentSourceAdapter = {
  id: "ep_legislative_observatory",
  name: EU_SOURCE_LABELS.ep_legislative_observatory,

  async fetchDocuments(params) {
    return fetchEpObservatoryDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchEpObservatoryDocuments({ page: 1 });
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    return normalizeProcedure(raw as EpOpenDataRow);
  },

  async getLastSyncTimestamp() {
    return syncState.lastSync;
  },

  getStatus() {
    const localCount = getEuDocuments().filter(
      (doc) => doc.source === "ep_legislative_observatory",
    ).length;
    return {
      id: "ep_legislative_observatory",
      name: EU_SOURCE_LABELS.ep_legislative_observatory,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Live via EP Open Data /procedures (jaarfilter). Geen OEIL bulk-RSS; procedure-metadata + link naar OEIL-dossier.",
      syncFrequencyMinutes: 720,
      accessMethod: "ep_open_data",
      reliability: "medium",
    };
  },
};