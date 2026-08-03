import { XMLParser } from "fast-xml-parser";
import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  mapDocumentType,
  mapOrganisation,
  toIsoDate,
} from "@/lib/sources/normalize";
import { resolveSinceDate } from "@/lib/archive/config";

const SRU_BASE = "https://repository.overheid.nl/sru";

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "idle";

/** Aparte syncstatus voor de Eerste Kamer-adapter (deelt de KOOP SRU-bron,
 * maar mag de statuskaart van "officiele_bekendmakingen" niet overschrijven). */
let ekLastSync: string | null = null;
let ekLastCount = 0;
let ekLastError: string | null = null;
let ekLastStatus: SourceSyncStatus["status"] = "idle";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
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
  if (typeof value === "object" && value !== null && "#text" in value) {
    return String((value as { "#text": string })["#text"]);
  }
  return null;
}

interface NormalizedSruItem {
  identifier: string;
  title: string;
  type: string | null;
  creator: string | null;
  modified: string | null;
  issued: string | null;
  url: string;
}

function extractRecords(xml: string): {
  total: number;
  items: NormalizedSruItem[];
} {
  const parsed = parser.parse(xml) as {
    searchRetrieveResponse?: {
      numberOfRecords?: number | string;
      records?: { record?: unknown };
    };
  };

  const response = parsed.searchRetrieveResponse;
  const total = Number(response?.numberOfRecords ?? 0);
  const records = asArray(response?.records?.record);

  const items: NormalizedSruItem[] = [];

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
          enrichedData?: {
            preferredUrl?: string;
          };
        };
      };
    };

    const kern = recordObj.recordData?.gzd?.originalData?.meta?.owmskern ?? {};
    const mantel =
      recordObj.recordData?.gzd?.originalData?.meta?.owmsmantel ?? {};
    const identifier =
      pickText(kern.identifier) ??
      pickText(kern["dcterms:identifier"]) ??
      crypto.randomUUID();
    const title =
      pickText(kern.title) ??
      pickText(kern["dcterms:title"]) ??
      `Publicatie ${identifier}`;
    const type =
      pickText(kern.type) ?? pickText(kern["dcterms:type"]) ?? null;
    const creator =
      pickText(kern.creator) ?? pickText(kern["dcterms:creator"]) ?? null;
    const modified =
      pickText(kern.modified) ?? pickText(kern["dcterms:modified"]) ?? null;
    const issued =
      pickText(mantel.issued) ??
      pickText(mantel["dcterms:issued"]) ??
      modified;
    const preferred =
      pickText(recordObj.recordData?.gzd?.enrichedData?.preferredUrl) ??
      `https://zoek.officielebekendmakingen.nl/${identifier}.html`;

    items.push({
      identifier,
      title,
      type,
      creator,
      modified,
      issued,
      url: preferred,
    });
  }

  return { total, items };
}

function normalizeSruItem(item: NormalizedSruItem): Document {
  const publishedAt = toIsoDate(item.issued ?? item.modified);
  return {
    id: `ob-${item.identifier}`,
    externalId: item.identifier,
    source: "officiele_bekendmakingen",
    title: item.title,
    documentType: mapDocumentType(item.type ?? "Officiële bekendmaking"),
    publishedAt,
    modifiedAt: toIsoDate(item.modified ?? item.issued),
    organisation: mapOrganisation(item.creator, "Algemene Zaken"),
    author: item.creator,
    summary: item.title,
    bodyText: [item.type, item.creator, item.title].filter(Boolean).join(". "),
    sourceUrl: item.url,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      identifier: item.identifier,
      type: item.type,
      creator: item.creator,
    },
    createdAt: new Date().toISOString(),
  };
}

export const officieleBekendmakingenAdapter: DocumentSourceAdapter = {
  id: "officiele_bekendmakingen" satisfies DocumentSource,
  name: "Officiële bekendmakingen (KOOP SRU)",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const page = params.page ?? 1;
      const pageSize = 100;
      const startRecord = (page - 1) * pageSize + 1;
      const since = (
        resolveSinceDate("officiele_bekendmakingen", params) ?? "2025-01-01"
      ).slice(0, 10);
      const query = `(c.product-area==officielepublicaties and dt.modified>=${since})`;
      const url =
        `${SRU_BASE}?operation=searchRetrieve&version=2.0` +
        `&query=${encodeURIComponent(query)}` +
        `&startRecord=${startRecord}&maximumRecords=${pageSize}`;

      const response = await fetch(url, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`KOOP SRU HTTP ${response.status}`);
      }
      const xml = await response.text();
      const { total, items } = extractRecords(xml);
      const docs = items.map(normalizeSruItem);
      lastSync = new Date().toISOString();
      lastCount = total;
      lastStatus = "ok";
      return docs;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende SRU-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    const query = `(c.product-area==officielepublicaties and dt.identifier==${externalId})`;
    const url =
      `${SRU_BASE}?operation=searchRetrieve&version=2.0` +
      `&query=${encodeURIComponent(query)}&maximumRecords=1`;
    const response = await fetch(url, { next: { revalidate: 0 } });
    if (!response.ok) return null;
    const xml = await response.text();
    const { items } = extractRecords(xml);
    const first = items[0];
    return first ? normalizeSruItem(first) : null;
  },

  normalizeDocument(raw) {
    return normalizeSruItem(raw as NormalizedSruItem);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "officiele_bekendmakingen",
      name: "Officiële bekendmakingen (KOOP SRU)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
    };
  },
};

/** Eerste Kamer: geen eigen API — parlementaire publicaties via KOOP. */
export const eersteKamerAdapter: DocumentSourceAdapter = {
  id: "eerste_kamer",
  name: "Eerste Kamer (via KOOP)",

  async fetchDocuments(params = {}) {
    ekLastStatus = "syncing";
    ekLastError = null;
    try {
      const page = params.page ?? 1;
      const pageSize = 100;
      const startRecord = (page - 1) * pageSize + 1;
      const since = (
        resolveSinceDate("eerste_kamer", params) ?? "2025-01-01"
      ).slice(0, 10);
      const query =
        `(c.product-area==officielepublicaties and dt.modified>=${since}` +
        ` and cql.textAndIndexes="Eerste Kamer")`;
      const url =
        `${SRU_BASE}?operation=searchRetrieve&version=2.0` +
        `&query=${encodeURIComponent(query)}` +
        `&startRecord=${startRecord}&maximumRecords=${pageSize}`;

      const response = await fetch(url, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`KOOP SRU (Eerste Kamer) HTTP ${response.status}`);
      }
      const xml = await response.text();
      const { total, items } = extractRecords(xml);
      ekLastSync = new Date().toISOString();
      ekLastCount = total;
      ekLastStatus = "ok";
      return items.map((item) => {
        const doc = normalizeSruItem(item);
        return {
          ...doc,
          id: `ek-${item.identifier}`,
          source: "eerste_kamer" as const,
          organisation: "Eerste Kamer" as const,
        };
      });
    } catch (error) {
      ekLastStatus = "error";
      ekLastError =
        error instanceof Error ? error.message : "Onbekende SRU-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    return officieleBekendmakingenAdapter.fetchDocumentById(externalId);
  },

  normalizeDocument(raw) {
    const doc = normalizeSruItem(raw as NormalizedSruItem);
    return { ...doc, source: "eerste_kamer", organisation: "Eerste Kamer" };
  },

  async getLastSyncTimestamp() {
    return ekLastSync;
  },

  getStatus() {
    return {
      id: "eerste_kamer",
      name: "Eerste Kamer (via KOOP)",
      status: ekLastStatus,
      lastSyncedAt: ekLastSync,
      documentCount: ekLastCount,
      errorMessage: ekLastError,
      enabled: true,
    };
  },
};
