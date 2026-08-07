import type { Document, EuDocumentType, EuStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";

const HYS_SEARCH_API =
  "https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives";

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;

interface HysTranslation {
  value?: string;
  language?: string;
  field?: string;
}

interface HysStatus {
  frontEndStage?: string;
  receivingFeedbackStatus?: string;
  feedbackStartDate?: string;
  feedbackEndDate?: string;
  isCurrent?: boolean;
}

interface HysInitiative {
  id?: number;
  initiativeStatus?: string;
  reference?: string;
  foreseenActType?: string;
  shortTitle?: string;
  initiativeTranslations?: HysTranslation[];
  currentStatuses?: HysStatus[];
  topics?: Array<{ code?: string; label?: string }>;
}

interface HysSearchResponse {
  initiativeResultDtoPage?: {
    content?: HysInitiative[];
    totalElements?: number;
  };
}

function translationFor(
  initiative: HysInitiative,
  language: string,
  field = "SHORT_TITLE",
): string | null {
  const match = initiative.initiativeTranslations?.find(
    (item) => item.language === language && item.field === field,
  );
  return match?.value?.trim() ?? null;
}

function parseHysDate(value: string | undefined): string | null {
  if (!value) return null;
  const normalized = value.replace(/\//g, "-").replace(" ", "T");
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function mapActType(type: string | undefined): EuDocumentType {
  switch (type) {
    case "EVL":
      return "call_for_evidence";
    case "IMPACT_ASSESS":
      return "impact_assessment";
    case "COMMUNIC":
      return "com_document";
    default:
      return "public_consultation";
  }
}

function mapEuStatus(status: HysStatus | undefined): EuStatus {
  if (status?.receivingFeedbackStatus === "OPEN") return "consultation_open";
  if (status?.receivingFeedbackStatus === "CLOSED") return "consultation_closed";
  return "announced";
}

function normalizeInitiative(raw: HysInitiative): Document {
  const id = String(raw.id ?? raw.reference ?? crypto.randomUUID());
  const currentStatus =
    raw.currentStatuses?.find((item) => item.isCurrent) ?? raw.currentStatuses?.[0];
  const titleEn =
    translationFor(raw, "EN") ?? raw.shortTitle?.trim() ?? "Have Your Say initiative";
  const titleNl = translationFor(raw, "NL");
  const title = titleNl ?? titleEn;
  const primaryTitle = title;
  const hysLanguage = titleNl ? "NL" : "EN";
  const publishedAt =
    parseHysDate(currentStatus?.feedbackStartDate) ?? new Date().toISOString();
  const consultationDeadline = parseHysDate(currentStatus?.feedbackEndDate);
  const documentType = mapActType(raw.foreseenActType);

  return {
    id: `hys-${id}`,
    externalId: id,
    source: "have_your_say",
    title,
    titleEn,
    titleNl,
    documentType,
    publishedAt,
    modifiedAt: publishedAt,
    organisation: "Europese Commissie",
    author: "Europese Commissie",
    summary: `${primaryTitle}${consultationDeadline ? `. Feedback until ${consultationDeadline.slice(0, 10)}.` : ""}`,
    bodyText: [
      primaryTitle,
      raw.reference,
      raw.foreseenActType,
      currentStatus?.frontEndStage,
      currentStatus?.receivingFeedbackStatus,
    ]
      .filter(Boolean)
      .join(". "),
    sourceUrl: `https://ec.europa.eu/info/law/better-regulation/have-your-say/initiatives/${id}-${hysLanguage}`,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      reference: raw.reference ?? null,
      foreseenActType: raw.foreseenActType ?? null,
      frontEndStage: currentStatus?.frontEndStage ?? null,
      liveSource: true,
      adapterVersion: 3,
      htmlUrl: `https://ec.europa.eu/info/law/better-regulation/have-your-say/initiatives/${id}-${hysLanguage}`,
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    legislativeStage: "consultation",
    procedureType: "non_legislative_procedure",
    accessStatus: "public",
    euStatus: mapEuStatus(currentStatus),
    consultationDeadline,
  };
}

export async function fetchHaveYourSayDocuments(options?: {
  page?: number;
  dateFrom?: string;
  since?: string;
  historical?: boolean;
}): Promise<Document[]> {
  try {
    // Adapter pages are 1-based; HYS API is 0-based.
    const page = Math.max(0, (options?.page ?? 1) - 1);
    const dateFromMs = options?.since
      ? new Date(options.since).getTime()
      : options?.dateFrom
        ? new Date(options.dateFrom).getTime()
        : options?.historical
          ? new Date(resolveEuSyncDateFrom({ historical: true })).getTime()
          : new Date(resolveEuSyncDateFrom()).getTime();

    // Always include CLOSED so a 2-year window matches NL-scale archive coverage.
    const statuses = ["ACTIVE", "CLOSED"] as const;
    const documents: Document[] = [];

    for (const status of statuses) {
      const params = new URLSearchParams({
        language: "EN",
        page: String(page),
        size: "50",
        initiativeStatuses: status,
      });

      const response = await fetch(`${HYS_SEARCH_API}?${params.toString()}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        throw new Error(`Have Your Say API HTTP ${response.status}`);
      }

      const payload = (await response.json()) as HysSearchResponse;
      const initiatives = payload.initiativeResultDtoPage?.content ?? [];
      documents.push(
        ...initiatives
          .map(normalizeInitiative)
          .filter((doc) => {
            if (dateFromMs === null) return true;
            return new Date(doc.publishedAt).getTime() >= dateFromMs;
          }),
      );
    }

    lastSync = new Date().toISOString();
    lastCount = documents.length;
    lastError = null;
    return documents;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Have Your Say sync mislukt";
    lastError = message;
    throw error instanceof Error ? error : new Error(message);
  }
}

/** Targeted Have Your Say search for dossier enrichment (ACTIVE + CLOSED initiatives). */
export async function searchHaveYourSayByText(
  text: string,
  options?: { limit?: number; timeoutMs?: number },
): Promise<Document[]> {
  const query = text.trim();
  if (!query) return [];
  const limit = options?.limit ?? 12;
  // Enrichment must fail fast — HYS is often slow/unreachable from serverless.
  const timeoutMs = options?.timeoutMs ?? 10_000;
  const documents: Document[] = [];
  const seen = new Set<string>();

  for (const status of ["ACTIVE", "CLOSED"] as const) {
    const params = new URLSearchParams({
      language: "EN",
      page: "0",
      size: String(Math.min(limit, 50)),
      initiativeStatuses: status,
      text: query,
    });

    let response: Response;
    try {
      response = await fetch(`${HYS_SEARCH_API}?${params.toString()}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const aborted =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      throw new Error(
        aborted
          ? `Have Your Say timeout (${Math.round(timeoutMs / 1000)}s)`
          : error instanceof Error
            ? error.message
            : "Have Your Say mislukt",
      );
    }

    if (!response.ok) {
      throw new Error(`Have Your Say API HTTP ${response.status}`);
    }

    const payload = (await response.json()) as HysSearchResponse;
    for (const initiative of payload.initiativeResultDtoPage?.content ?? []) {
      const doc = normalizeInitiative(initiative);
      if (seen.has(doc.id)) continue;
      seen.add(doc.id);
      documents.push(doc);
      if (documents.length >= limit) return documents;
    }
  }

  return documents;
}

export const haveYourSayAdapter: DocumentSourceAdapter = {
  id: "have_your_say",
  name: "Have Your Say",

  async fetchDocuments(params) {
    return fetchHaveYourSayDocuments({
      page: params?.page,
      dateFrom: params?.dateFrom,
      since: params?.since,
      historical: params?.historical,
    });
  },

  async fetchDocumentById(externalId) {
    const docs = await fetchHaveYourSayDocuments({ page: 1 });
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    return normalizeInitiative(raw as HysInitiative);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "have_your_say",
      name: "Have Your Say",
      status: lastError ? "error" : lastSync ? "ok" : "idle",
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
      monitoringArea: "EU",
      connectionNote:
        "Live via Better Regulation Portal API (brpapi/searchInitiatives). Haalt ACTIVE + CLOSED op; datumfilter via sync-window (~2 jaar).",
      syncFrequencyMinutes: 360,
      accessMethod: "rest_api",
      reliability: "high",
    };
  },
};

export function reportHaveYourSaySyncError(message: string): void {
  lastError = message;
}
