import { XMLParser } from "fast-xml-parser";
import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  mapDocumentType,
  mapOrganisation,
  toIsoDate,
} from "@/lib/sources/normalize";
import { attachNlIdentifiersToDocument } from "@/lib/sources/nl-dedup";
import { getOepPublicatienamen, resolveSinceDate } from "@/lib/archive/config";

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
      diagnostics?: unknown;
    };
  };

  const response = parsed.searchRetrieveResponse;
  if (response?.diagnostics) {
    const detail = JSON.stringify(response.diagnostics);
    // SRU diagnostic 61: first record position out of range = past the end.
    if (/info:srw\/diagnostic\/1\/61(?!\d)/.test(detail)) return { total: 0, items: [] };
    // A rejected query also reports 0 records; without this check every
    // window would silently "complete" empty.
    throw new Error(`SRU diagnostics: ${detail.slice(0, 300)}`);
  }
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
  const base: Document = {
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
      derivedVia: "koop_sru",
    },
    createdAt: new Date().toISOString(),
  };
  return attachNlIdentifiersToDocument(base);
}

/** Creator-index is sharper than full-text phrase (fewer TK false positives). */
function buildEersteKamerQuery(since: string): string {
  return (
    `(c.product-area==officielepublicaties and dt.modified>=${since}` +
    ` and dt.creator="Eerste Kamer")`
  );
}

function isEersteKamerCreator(creator: string | null): boolean {
  if (!creator) return false;
  const c = creator.toLowerCase();
  if (/tweede\s+kamer/.test(c)) return false;
  return /eerste\s+kamer/.test(c);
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
      const until = params.dateTo?.slice(0, 10);
      // Month windows MUST bound the upper date. Without dateTo, KOOP returns
      // ~1.5M hits for modified>=2024-08-01 vs ~86k for a single month — months
      // never reach hasMore=false and later windows re-scan overlapping docs.
      const dateClause = until
        ? `dt.modified>=${since} and dt.modified<=${until}`
        : `dt.modified>=${since}`;
      const publicatienaamClause = getOepPublicatienamen()
        .map((name) => `w.publicatienaam=="${name}"`)
        .join(" or ");
      const query = `(c.product-area==officielepublicaties and ${dateClause} and (${publicatienaamClause}))`;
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
      let docs = items.map(normalizeSruItem);
      if (until) {
        docs = docs.filter((doc) => {
          const day = (doc.modifiedAt || doc.publishedAt || "").slice(0, 10);
          if (!day) return true;
          return day >= since && day <= until;
        });
      }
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
      connectionNote: "KOOP SRU product-area officielepublicaties.",
      accessMethod: "sru",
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
      const query = buildEersteKamerQuery(since);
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
      // Defence-in-depth: drop non-EK creators that may slip through index noise.
      const filtered = items.filter((item) => isEersteKamerCreator(item.creator));
      ekLastSync = new Date().toISOString();
      ekLastCount = filtered.length < items.length ? filtered.length : total;
      ekLastStatus = "ok";
      return filtered.map((item) => {
        const doc = normalizeSruItem(item);
        return attachNlIdentifiersToDocument({
          ...doc,
          id: `ek-${item.identifier}`,
          source: "eerste_kamer" as const,
          organisation: "Eerste Kamer" as const,
          metadata: {
            ...doc.metadata,
            derivedVia: "koop_sru",
            derivedFilter: "dt.creator=Eerste Kamer",
          },
        });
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
    return {
      ...doc,
      source: "eerste_kamer",
      organisation: "Eerste Kamer",
    };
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
      connectionNote:
        "Afgeleid via KOOP SRU (dt.creator = Eerste Kamer). Geen eigen open-data-API.",
      accessMethod: "sru",
      reliability: "partial",
    };
  },
};

/** Exported for unit tests / probes. */
export const _ekQueryForTests = { buildEersteKamerQuery, isEersteKamerCreator };
