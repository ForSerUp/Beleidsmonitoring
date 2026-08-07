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
 * Wetgevingskalender via KOOP-zoekservice (SRU).
 * Connections: `wgk` (NL wetgevingsvoortgang) + `eur` (EU-implementatie).
 * Explain (live 2026-08-03): HTTP 200.
 */
const SRU_BASE = "https://zoekservice.overheid.nl/sru/Search";
const CONNECTIONS = ["wgk", "eur"] as const;

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "idle";
let lastUpstreamTotal: number | null = null;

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

type WgkItem = {
  identifier: string;
  title: string;
  type: string | null;
  creator: string | null;
  modified: string | null;
  created: string | null;
  connection: string;
  url: string | null;
};

async function fetchSru(url: string): Promise<string> {
  const response = await fetch(url, { next: { revalidate: 0 } });
  const xml = await response.text();
  if (!xml.includes("searchRetrieveResponse") && !xml.includes("explainResponse")) {
    throw new Error(`WGK SRU HTTP ${response.status} (onverwachte respons)`);
  }
  return xml;
}

function extractRecords(
  xml: string,
  connection: string,
): { total: number; items: WgkItem[] } {
  const parsed = parser.parse(xml) as {
    searchRetrieveResponse?: {
      numberOfRecords?: number | string;
      records?: { record?: unknown };
    };
  };
  const response = parsed.searchRetrieveResponse;
  const total = Number(response?.numberOfRecords ?? 0);
  const records = asArray(response?.records?.record);
  const items: WgkItem[] = [];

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
    const title = pickText(kern.title) ?? `Wetgevingskalender ${identifier}`;
    items.push({
      identifier,
      title,
      type: pickText(kern.type),
      creator: pickText(kern.creator),
      modified: pickText(kern.modified),
      created: pickText(mantel.created) ?? pickText(kern.modified),
      connection,
      url:
        pickText(recordObj.recordData?.gzd?.enrichedData?.preferredUrl) ??
        pickText(kern.identifier),
    });
  }
  return { total, items };
}

function normalizeItem(item: WgkItem): Document {
  const publishedAt = toIsoDate(item.created ?? item.modified);
  const sourceUrl =
    item.url?.replace(/^http:/, "https:") ??
    `https://wetgevingskalender.overheid.nl/${item.identifier}`;
  return attachNlIdentifiersToDocument({
    id: `wgk-${item.connection}-${item.identifier}`,
    externalId: `${item.connection}:${item.identifier}`,
    source: "wetgevingskalender",
    title: item.title,
    documentType: mapDocumentType(item.type ?? "wetgevingskalender"),
    publishedAt,
    modifiedAt: toIsoDate(item.modified ?? item.created),
    organisation: mapOrganisation(item.creator, "Algemene Zaken"),
    author: item.creator,
    summary: `${item.title} (${item.connection.toUpperCase()})`,
    bodyText: [item.title, item.type, item.creator, item.connection]
      .filter(Boolean)
      .join(". "),
    sourceUrl,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      identifier: item.identifier,
      connection: item.connection,
      type: item.type,
      creator: item.creator,
    },
    createdAt: new Date().toISOString(),
  });
}

async function fetchConnectionPage(
  connection: (typeof CONNECTIONS)[number],
  page: number,
  since: string,
): Promise<{ total: number; items: WgkItem[]; docs: Document[] }> {
  const pageSize = 100;
  const startRecord = (page - 1) * pageSize + 1;
  const query = `dcterms.modified>=${since}`;
  const url =
    `${SRU_BASE}?operation=searchRetrieve&version=1.2&x-connection=${connection}` +
    `&query=${encodeURIComponent(query)}` +
    `&startRecord=${startRecord}&maximumRecords=${pageSize}`;
  const xml = await fetchSru(url);
  const { total, items } = extractRecords(xml, connection);
  return { total, items, docs: items.map(normalizeItem) };
}

export async function listWetgevingskalenderPage(options: {
  page?: number;
  since?: string;
  dateFrom?: string;
  connection?: (typeof CONNECTIONS)[number];
}): Promise<{ page: SourcePage; documents: Document[] }> {
  const page = options.page ?? 1;
  const since =
    options.since ??
    options.dateFrom ??
    resolveSinceDate("wetgevingskalender") ??
    "2024-01-01";
  const connection = options.connection ?? "wgk";
  const { total, items, docs } = await fetchConnectionPage(
    connection,
    page,
    since.slice(0, 10),
  );
  const pageSize = 100;
  const records: RawSourceRecord[] = items.map((item) => ({
    externalId: `${item.connection}:${item.identifier}`,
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
      watermark: since.slice(0, 10),
    },
    documents: docs,
  };
}

export const wetgevingskalenderAdapter: DocumentSourceAdapter = {
  id: "wetgevingskalender" satisfies DocumentSource,
  name: "Wetgevingskalender (WGK/EUR SRU)",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const page = params.page ?? 1;
      const since =
        resolveSinceDate("wetgevingskalender", params) ?? "2024-01-01";
      // Fetch both connections for the same page index (bounded interactive sync).
      const results = await Promise.all(
        CONNECTIONS.map((connection) =>
          fetchConnectionPage(connection, page, since.slice(0, 10)),
        ),
      );
      const docs = results.flatMap((r) => r.docs);
      lastUpstreamTotal = results.reduce((sum, r) => sum + r.total, 0);
      lastSync = new Date().toISOString();
      lastCount = lastUpstreamTotal;
      lastStatus = "ok";
      return docs;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende WGK SRU-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    const [connection, id] = externalId.includes(":")
      ? (externalId.split(":") as [string, string])
      : ["wgk", externalId];
    const query = `dcterms.identifier==${id}`;
    const url =
      `${SRU_BASE}?operation=searchRetrieve&version=1.2&x-connection=${connection}` +
      `&query=${encodeURIComponent(query)}&maximumRecords=1`;
    try {
      const xml = await fetchSru(url);
      const { items } = extractRecords(xml, connection);
      const first = items[0];
      return first ? normalizeItem(first) : null;
    } catch {
      return null;
    }
  },

  normalizeDocument(raw) {
    return normalizeItem(raw as WgkItem);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "wetgevingskalender",
      name: "Wetgevingskalender (WGK/EUR SRU)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
      monitoringArea: "NL",
      accessMethod: "SRU wgk+eur",
      connectionNote:
        lastUpstreamTotal != null
          ? `Laatste upstream total (wgk+eur): ${lastUpstreamTotal}`
          : "KOOP Wetgevingskalender — metadata; connections wgk (NL) en eur (EU-implementatie).",
    };
  },
};
