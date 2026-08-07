import { XMLParser } from "fast-xml-parser";
import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  mapDocumentType,
  mapOrganisation,
  toIsoDate,
} from "@/lib/sources/normalize";
import { attachNlIdentifiersToDocument } from "@/lib/sources/nl-dedup";
import { resolveSinceDate } from "@/lib/archive/config";
import { hashPayload } from "@/lib/archive/hash";
import type { RawSourceRecord, SourcePage } from "@/lib/archive/types";

/**
 * CVDR — centrale voorziening decentrale regelgeving (KOOP SRU).
 * Endpoint: zoekservice.overheid.nl with x-connection=cvdr
 */
const SRU_BASE = "https://zoekservice.overheid.nl/sru/Search";

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "idle";

const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  trimValues: true,
});

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function pickText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "object" && "#text" in (value as Record<string, unknown>)) {
    return String((value as { "#text": string })["#text"]);
  }
  return null;
}

type CvdrItem = {
  identifier: string;
  title: string;
  type: string | null;
  creator: string | null;
  authority: string | null;
  modified: string | null;
  created: string | null;
  url: string | null;
};

async function fetchSru(url: string): Promise<string> {
  const response = await fetch(url, { next: { revalidate: 0 } });
  const xml = await response.text();
  if (!xml.includes("searchRetrieveResponse") && !xml.includes("explainResponse")) {
    throw new Error(`CVDR SRU HTTP ${response.status} (onverwachte respons)`);
  }
  return xml;
}

function extractRecords(xml: string): { total: number; items: CvdrItem[] } {
  const parsed = parser.parse(xml) as {
    searchRetrieveResponse?: {
      numberOfRecords?: number | string;
      records?: { record?: unknown };
    };
  };
  const response = parsed.searchRetrieveResponse;
  const total = Number(response?.numberOfRecords ?? 0);
  const records = asArray(response?.records?.record);
  const items: CvdrItem[] = [];

  for (const record of records) {
    const recordObj = record as {
      recordData?: {
        gzd?: {
          originalData?: {
            meta?: {
              owmskern?: Record<string, unknown>;
              owmsmantel?: Record<string, unknown>;
            };
          };
          enrichedData?: { preferredUrl?: string };
        };
      };
    };
    const kern = recordObj.recordData?.gzd?.originalData?.meta?.owmskern ?? {};
    const mantel =
      recordObj.recordData?.gzd?.originalData?.meta?.owmsmantel ?? {};
    const identifier = pickText(kern.identifier) ?? crypto.randomUUID();
    items.push({
      identifier,
      title: pickText(kern.title) ?? `Regeling ${identifier}`,
      type: pickText(kern.type),
      creator: pickText(kern.creator),
      authority: pickText(kern.authority),
      modified: pickText(kern.modified),
      created: pickText(mantel.created) ?? pickText(kern.modified),
      url: pickText(recordObj.recordData?.gzd?.enrichedData?.preferredUrl),
    });
  }
  return { total, items };
}

function normalizeItem(item: CvdrItem): Document {
  const publishedAt = toIsoDate(item.created ?? item.modified);
  const sourceUrl =
    item.url?.replace(/^http:/, "https:") ??
    `https://lokaleregelgeving.overheid.nl/${item.identifier}`;
  return attachNlIdentifiersToDocument({
    id: `cvdr-${item.identifier}`,
    externalId: item.identifier,
    source: "cvdr",
    title: item.title,
    documentType: mapDocumentType(item.type ?? "lokale regeling"),
    publishedAt,
    modifiedAt: toIsoDate(item.modified ?? item.created),
    organisation: mapOrganisation(
      item.authority ?? item.creator,
      "Gemeente",
    ),
    author: item.creator,
    summary: item.title,
    bodyText: [item.title, item.type, item.authority, item.creator]
      .filter(Boolean)
      .join(". "),
    sourceUrl,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      identifier: item.identifier,
      type: item.type,
      creator: item.creator,
      authority: item.authority,
    },
    createdAt: new Date().toISOString(),
  });
}

export async function listCvdrPage(options: {
  page?: number;
  since?: string;
  dateFrom?: string;
}): Promise<{ page: SourcePage; documents: Document[] }> {
  const page = options.page ?? 1;
  const pageSize = 100;
  const startRecord = (page - 1) * pageSize + 1;
  const since =
    (options.since ??
      options.dateFrom ??
      resolveSinceDate("cvdr") ??
      "2024-01-01"
    ).slice(0, 10);
  const query = `dcterms.modified>=${since}`;
  const url =
    `${SRU_BASE}?operation=searchRetrieve&version=2.0&x-connection=cvdr` +
    `&query=${encodeURIComponent(query)}` +
    `&startRecord=${startRecord}&maximumRecords=${pageSize}`;
  const xml = await fetchSru(url);
  const { total, items } = extractRecords(xml);
  const documents = items.map(normalizeItem);
  const records: RawSourceRecord[] = items.map((item) => ({
    externalId: item.identifier,
    rawHash: hashPayload(item),
    payload: item,
    contentType: "application/xml",
    publishedAt: item.created,
    modifiedAt: item.modified,
    sourceUrl: item.url,
    title: item.title,
  }));
  const hasMore = page * pageSize < total;
  return {
    page: {
      records,
      nextCursor: hasMore ? String(page + 1) : null,
      upstreamTotal: total,
      hasMore,
      watermark: since,
    },
    documents,
  };
}

export const cvdrAdapter: DocumentSourceAdapter = {
  id: "cvdr" satisfies DocumentSource,
  name: "CVDR lokale regelingen (SRU)",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const since = resolveSinceDate("cvdr", params) ?? "2024-01-01";
      const { page, documents } = await listCvdrPage({
        page: params.page ?? 1,
        since,
      });
      lastSync = new Date().toISOString();
      lastCount = page.upstreamTotal ?? documents.length;
      lastStatus = "ok";
      return documents;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende CVDR SRU-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    const query = `dcterms.identifier==${externalId}`;
    const url =
      `${SRU_BASE}?operation=searchRetrieve&version=2.0&x-connection=cvdr` +
      `&query=${encodeURIComponent(query)}&maximumRecords=1`;
    try {
      const xml = await fetchSru(url);
      const { items } = extractRecords(xml);
      const first = items[0];
      return first ? normalizeItem(first) : null;
    } catch {
      return null;
    }
  },

  normalizeDocument(raw) {
    return normalizeItem(raw as CvdrItem);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "cvdr",
      name: "CVDR lokale regelingen (SRU)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
      monitoringArea: "NL",
      accessMethod: "SRU cvdr",
      connectionNote:
        "Decentrale regelingen (gemeente/provincie/waterschap). Verifieer schema in staging vóór backfill.",
    };
  },
};
