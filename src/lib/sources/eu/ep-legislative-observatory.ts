import type { Document, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import {
  resolveEuSyncDateFrom,
  yearFromDateFrom,
} from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import { toIsoDate } from "@/lib/sources/normalize";
import {
  epProcedureUrl,
  fetchEpOpenData,
  type EpOpenDataRow,
} from "@/lib/sources/eu/ep-open-data-client";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

function procedureTypeCode(processType: string | undefined): string {
  return processType?.split("/").pop()?.replace(/[()]/g, "") ?? "COD";
}

function normalizeProcedure(row: EpOpenDataRow): Document {
  const processId = row.process_id ?? row.identifier ?? row.id ?? "unknown";
  const typeCode = procedureTypeCode(row.process_type);
  const procedureId = `${processId}(${typeCode})`;
  const titleEn = typeof row.label === "string" ? row.label : procedureId;
  const publishedAt = toIsoDate(new Date().toISOString());

  return {
    id: `ep-obs-${processId.replace(/\//g, "-")}`,
    externalId: processId,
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
    sourceUrl: epProcedureUrl(procedureId),
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      processType: row.process_type ?? null,
      epProcedureUri: row.id ?? null,
      liveSource: true,
      accessMethod: "ep_open_data_procedures",
      metadataOnly: true,
      htmlUrl: epProcedureUrl(procedureId),
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    procedureId,
    legislativeStage: "european_parliament",
    procedureType: "ordinary_legislative_procedure",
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
  const dateFrom = resolveEuSyncDateFrom(options);
  const year = yearFromDateFrom(dateFrom);
  const page = options?.page ?? 1;
  const limit = 40;
  const offset = (page - 1) * limit;

  const rows = await fetchEpOpenData("procedures", {
    year,
    limit,
    offset,
  });

  const documents = rows
    .filter((row) => row.process_id || row.label)
    .map(normalizeProcedure);

  syncState.lastSync = new Date().toISOString();
  syncState.lastCount = documents.length;
  syncState.lastError = null;
  return documents;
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