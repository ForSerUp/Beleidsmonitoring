import type { Document, EpCommittee, EuDocumentType } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import {
  resolveEuSyncDateFrom,
  yearsInEuSyncWindow,
} from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import { toIsoDate } from "@/lib/sources/normalize";
import {
  enrichEpOpenDataRows,
  epSourceUrlForDocument,
  epTitlesFromRow,
  extractComNumberFromEpRow,
  extractEpAttachmentUrls,
  extractEpCommittee,
  extractEpRapporteur,
  extractProcedureIdFromEpRow,
  fetchEpOpenData,
  mapEpProcessTypeToProcedureType,
  mapEpWorkTypeToDocumentType,
  type EpOpenDataRow,
} from "@/lib/sources/eu/ep-open-data-client";

const syncState = {
  lastSync: null as string | null,
  lastCount: 0,
  lastError: null as string | null,
};

const EP_DOC_ENDPOINTS = [
  "committee-documents",
  "plenary-documents",
  "adopted-texts",
] as const;

/** Per endpoint × year page size (raised toward NL-scale coverage). */
const EP_DOC_PAGE_SIZE = 50;

function normalizeEpDocument(
  row: EpOpenDataRow,
  endpoint: (typeof EP_DOC_ENDPOINTS)[number],
): Document {
  const identifier = row.identifier ?? row.id ?? "unknown";
  const { title, titleNl, titleEn } = epTitlesFromRow(row);
  const publishedAt = toIsoDate(row.document_date ?? new Date().toISOString());
  const documentType = mapEpWorkTypeToDocumentType(row.work_type) as EuDocumentType;
  const procedureId = extractProcedureIdFromEpRow(row);
  const comNumber = extractComNumberFromEpRow(row);
  const committeeCode = extractEpCommittee(row);
  const rapporteur = extractEpRapporteur(row);
  const { pdfUrl, docxUrl, htmlUrl } = extractEpAttachmentUrls(row);
  const publicLabel = typeof row.label === "string" ? row.label : identifier;
  // Prefer DOCX for Mammoth HTML preview (NL parity), then native HTML, then PDF.
  const contentType = docxUrl
    ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    : htmlUrl
      ? "text/html"
      : pdfUrl
        ? "application/pdf"
        : null;

  return {
    id: `ep-od-${identifier.replace(/[^a-zA-Z0-9-]/g, "-")}`,
    externalId: identifier,
    source: "ep_open_data",
    title,
    titleEn: titleEn ?? (titleNl ? title : null),
    titleNl,
    documentType,
    publishedAt,
    modifiedAt: publishedAt,
    organisation: "Europees Parlement",
    author: "Europees Parlement",
    summary: titleNl && titleEn && titleEn !== titleNl ? titleEn : title,
    bodyText: [title, titleNl, titleEn, row.work_type, endpoint, procedureId, comNumber]
      .filter(Boolean)
      .join(". "),
    sourceUrl: htmlUrl
      ?? epSourceUrlForDocument({
        identifier,
        procedureId,
      }),
    topics: [],
    politicalParty: null,
    politician: null,
    committee: (committeeCode as EpCommittee) ?? null,
    rapporteur,
    metadata: {
      epEndpoint: endpoint,
      workType: row.work_type ?? null,
      epUri: row.id ?? null,
      epNumber: row.epNumber ?? null,
      liveSource: true,
      accessMethod: "ep_open_data",
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(docxUrl ? { docxUrl } : {}),
      ...(htmlUrl ? { htmlUrl } : {}),
      ...(contentType ? { contentType } : {}),
      ...(procedureId ? { epProcedureId: procedureId } : {}),
      ...(comNumber ? { comNumber } : {}),
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    epDocumentNumber: publicLabel,
    procedureId: procedureId ?? undefined,
    comNumber: comNumber ?? undefined,
    legislativeStage:
      endpoint === "plenary-documents" || endpoint === "adopted-texts"
        ? "european_parliament"
        : "european_parliament",
    procedureType: mapEpProcessTypeToProcedureType(row.process_type, procedureId),
    accessStatus: "public",
    euStatus: "in_progress",
  };
}

export async function fetchEpOpenDataDocuments(options?: {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  page?: number;
}): Promise<Document[]> {
  try {
    const dateFrom = resolveEuSyncDateFrom(options);
    // EP Open Data requires a year filter — walk every year in the sync window
    // (previously only the dateFrom year was fetched, which hid ~1–2 years of docs).
    const years = yearsInEuSyncWindow(dateFrom);
    const page = options?.page ?? 1;
    const limit = EP_DOC_PAGE_SIZE;
    const offset = (page - 1) * limit;

    const listRows: Array<{ row: EpOpenDataRow; endpoint: (typeof EP_DOC_ENDPOINTS)[number] }> =
      [];
    const seen = new Set<string>();

    for (const year of years) {
      for (const endpoint of EP_DOC_ENDPOINTS) {
        const rows = await fetchEpOpenData(endpoint, { year, limit, offset });
        for (const row of rows) {
          const key = row.identifier ?? row.id;
          if (!key || seen.has(String(key))) continue;
          seen.add(String(key));
          listRows.push({ row, endpoint });
        }
      }
    }

    const enrichedRows = await enrichEpOpenDataRows(listRows.map((item) => item.row));
    const documents = enrichedRows.map((row, index) =>
      normalizeEpDocument(row, listRows[index]?.endpoint ?? "committee-documents"),
    );

    syncState.lastSync = new Date().toISOString();
    syncState.lastCount = documents.length;
    syncState.lastError = null;
    return documents;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "EP Open Data sync mislukt";
    syncState.lastError = message;
    throw error instanceof Error ? error : new Error(message);
  }
}

export const epOpenDataAdapter: DocumentSourceAdapter = {
  id: "ep_open_data",
  name: EU_SOURCE_LABELS.ep_open_data,

  async fetchDocuments(params) {
    return fetchEpOpenDataDocuments(params);
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchEpOpenDataDocuments({ page: 1 });
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    const payload = raw as { row: EpOpenDataRow; endpoint: string };
    return normalizeEpDocument(
      payload.row,
      (payload.endpoint as (typeof EP_DOC_ENDPOINTS)[number]) ?? "committee-documents",
    );
  },

  async getLastSyncTimestamp() {
    return syncState.lastSync;
  },

  getStatus() {
    const localCount = getEuDocuments().filter((doc) => doc.source === "ep_open_data").length;
    return {
      id: "ep_open_data",
      name: EU_SOURCE_LABELS.ep_open_data,
      status: syncState.lastError ? "error" : syncState.lastSync ? "ok" : "idle",
      lastSyncedAt: syncState.lastSync,
      documentCount: Math.max(syncState.lastCount, localCount),
      errorMessage: syncState.lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Live via EP Open Data v2 (commissie-, plenum- en aangenomen teksten). Jaarfilter verplicht; geen API-sleutel.",
      syncFrequencyMinutes: 720,
      accessMethod: "ep_open_data",
      reliability: "high",
    };
  },
};
