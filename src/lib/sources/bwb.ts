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

/**
 * Basiswettenbestand (BWB) / wetten.nl via de KOOP-zoekservice (SRU 2.0).
 * Geverifieerd (juli 2026):
 *   https://zoekservice.overheid.nl/sru/Search?operation=explain&version=2.0&x-connection=BWB
 * Zie docs/DATA_SOURCES.md §7.7.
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

interface BwbItem {
  identifier: string;
  title: string;
  type: string | null;
  creator: string | null;
  authority: string | null;
  modified: string | null;
  created: string | null;
  toestandUrl: string | null;
  toestandXmlUrl: string | null;
}

/**
 * De KOOP-zoekservice (`zoekservice.overheid.nl`) geeft consistent HTTP 406
 * terug — ook voor `operation=explain` — terwijl de body wél geldige
 * `searchRetrieveResponse`-XML met resultaten bevat (geverifieerd juli 2026).
 * We gaten daarom niet op `response.ok`, maar valideren de geparste body.
 */
async function fetchSru(url: string): Promise<string> {
  const response = await fetch(url, { next: { revalidate: 0 } });
  const xml = await response.text();
  if (!xml.includes("searchRetrieveResponse") && !xml.includes("explainResponse")) {
    throw new Error(`BWB SRU HTTP ${response.status} (onverwachte respons)`);
  }
  return xml;
}

function extractRecords(xml: string): { total: number; items: BwbItem[] } {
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

  const items: BwbItem[] = [];
  for (const record of records) {
    const recordObj = record as {
      recordData?: {
        gzd?: {
          originalData?: {
            meta?: {
              owmskern?: Record<string, unknown>;
              owmsmantel?: Record<string, unknown>;
              bwbipm?: Record<string, unknown>;
            };
          };
          enrichedData?: Record<string, unknown>;
        };
      };
    };

    const kern = recordObj.recordData?.gzd?.originalData?.meta?.owmskern ?? {};
    const mantel =
      recordObj.recordData?.gzd?.originalData?.meta?.owmsmantel ?? {};
    const ipm = recordObj.recordData?.gzd?.originalData?.meta?.bwbipm ?? {};
    const enriched = recordObj.recordData?.gzd?.enrichedData ?? {};

    const identifier = pickText(kern.identifier) ?? crypto.randomUUID();
    const title = pickText(kern.title) ?? `Regeling ${identifier}`;
    const type = pickText(kern.type);
    const creator = pickText(kern.creator);
    const authority = pickText(kern.authority);
    const modified = pickText(kern.modified);
    const created = pickText(mantel.created) ?? modified;
    const toestandUrl = pickText(ipm.toestand);
    const toestandXmlUrl = pickText(enriched.locatie_toestand);

    items.push({
      identifier,
      title,
      type,
      creator,
      authority,
      modified,
      created,
      toestandUrl,
      toestandXmlUrl,
    });
  }

  return { total, items };
}

function normalizeBwbItem(item: BwbItem): Document {
  const publishedAt = toIsoDate(item.created ?? item.modified);
  const sourceUrl =
    item.toestandUrl?.replace(/^http:/, "https:") ??
    `https://wetten.overheid.nl/${item.identifier}`;

  return attachNlIdentifiersToDocument({
    id: `bwb-${item.identifier}`,
    externalId: item.identifier,
    source: "bwb",
    title: item.title,
    documentType: mapDocumentType(item.type ?? "wet"),
    publishedAt,
    modifiedAt: toIsoDate(item.modified ?? item.created),
    organisation: mapOrganisation(
      item.authority ?? item.creator,
      "Algemene Zaken",
    ),
    author: item.creator,
    summary: `${item.title}${item.type ? ` (${item.type})` : ""}`,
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
      toestandXmlUrl: item.toestandXmlUrl,
    },
    createdAt: new Date().toISOString(),
  });
}

export const bwbAdapter: DocumentSourceAdapter = {
  id: "bwb" satisfies DocumentSource,
  name: "Wetten.nl / BWB (SRU)",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const page = params.page ?? 1;
      const pageSize = 100;
      const startRecord = (page - 1) * pageSize + 1;
      const since = (
        resolveSinceDate("bwb", params) ?? "2026-01-01"
      ).slice(0, 10);
      const until = params.dateTo?.slice(0, 10);
      const query = until
        ? `dcterms.modified>=${since} and dcterms.modified<=${until}`
        : `dcterms.modified>=${since}`;
      const url =
        `${SRU_BASE}?operation=searchRetrieve&version=2.0&x-connection=BWB` +
        `&query=${encodeURIComponent(query)}` +
        `&startRecord=${startRecord}&maximumRecords=${pageSize}`;

      const xml = await fetchSru(url);
      const { total, items } = extractRecords(xml);
      const docs = items.map(normalizeBwbItem);
      lastSync = new Date().toISOString();
      lastCount = total;
      lastStatus = "ok";
      return docs;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende BWB SRU-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    const query = `dcterms.identifier==${externalId}`;
    const url =
      `${SRU_BASE}?operation=searchRetrieve&version=2.0&x-connection=BWB` +
      `&query=${encodeURIComponent(query)}&maximumRecords=1`;
    try {
      const xml = await fetchSru(url);
      const { items } = extractRecords(xml);
      const first =
        items.find((item) => item.identifier === externalId) ?? items[0];
      return first ? normalizeBwbItem(first) : null;
    } catch {
      return null;
    }
  },

  normalizeDocument(raw) {
    return normalizeBwbItem(raw as BwbItem);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "bwb",
      name: "Wetten.nl / BWB (SRU)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
    };
  },
};
