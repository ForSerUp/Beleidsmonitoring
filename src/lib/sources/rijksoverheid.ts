import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { officieleBekendmakingenAdapter } from "@/lib/sources/officiele-bekendmakingen";
import { mapOrganisation, toIsoDate } from "@/lib/sources/normalize";
import { XMLParser } from "fast-xml-parser";
import { resolveSinceDate } from "@/lib/archive/config";

/**
 * Rijksoverheid document-RSS is verdwenen (2026).
 * We gebruiken KOOP SRU gefilterd op ministeriële creators + optioneel nieuws-HTML fallback niet.
 * Primair: recente officiële publicaties van ministeries.
 */

const SRU_BASE = "https://repository.overheid.nl/sru";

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
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "object" && value !== null && "#text" in value) {
    return String((value as { "#text": string })["#text"]);
  }
  return null;
}

export const rijksoverheidAdapter: DocumentSourceAdapter = {
  id: "rijksoverheid" satisfies DocumentSource,
  name: "Rijksoverheid (via KOOP)",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const page = params.page ?? 1;
      const pageSize = 100;
      const startRecord = (page - 1) * pageSize + 1;
      const since = (
        resolveSinceDate("rijksoverheid", params) ?? "2025-07-01"
      ).slice(0, 10);
      // Ministeriële bekendmakingen / publicaties
      const query =
        `(c.product-area==officielepublicaties and dt.modified>=${since}` +
        ` and (dt.creator="Ministerie van Economische Zaken"` +
        ` or dt.creator="Ministerie van Landbouw, Visserij, Voedselzekerheid en Natuur"` +
        ` or dt.creator="Ministerie van Klimaat en Groene Groei"` +
        ` or dt.creator="Ministerie van Infrastructuur en Waterstaat"` +
        ` or cql.textAndIndexes=ministerie))`;

      const url =
        `${SRU_BASE}?operation=searchRetrieve&version=2.0` +
        `&query=${encodeURIComponent(query)}` +
        `&startRecord=${startRecord}&maximumRecords=${pageSize}`;

      const response = await fetch(url, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`Rijksoverheid/KOOP HTTP ${response.status}`);
      }
      const xml = await response.text();
      const parsed = parser.parse(xml) as {
        searchRetrieveResponse?: {
          numberOfRecords?: number | string;
          records?: { record?: unknown };
        };
      };
      const total = Number(parsed.searchRetrieveResponse?.numberOfRecords ?? 0);
      const records = asArray(parsed.searchRetrieveResponse?.records?.record);

      const docs: Document[] = records.map((record, index) => {
        const recordObj = record as {
          recordData?: {
            gzd?: {
              originalData?: {
                meta?: {
                  owmskern?: Record<string, unknown>;
                };
              };
              enrichedData?: { preferredUrl?: string };
            };
          };
        };
        const kern =
          recordObj.recordData?.gzd?.originalData?.meta?.owmskern ?? {};
        const identifier =
          pickText(kern.identifier) ?? `rijk-${index}-${Date.now()}`;
        const title = pickText(kern.title) ?? `Publicatie ${identifier}`;
        const creator = pickText(kern.creator);
        const modified = pickText(kern.modified);
        const urlPreferred =
          pickText(recordObj.recordData?.gzd?.enrichedData?.preferredUrl) ??
          `https://zoek.officielebekendmakingen.nl/${identifier}.html`;

        return {
          id: `ro-${identifier}`,
          externalId: identifier,
          source: "rijksoverheid" as const,
          title,
          documentType: "Officiële bekendmaking" as const,
          publishedAt: toIsoDate(modified),
          modifiedAt: toIsoDate(modified),
          organisation: mapOrganisation(creator, "Algemene Zaken"),
          author: creator,
          summary: title,
          bodyText: [creator, title].filter(Boolean).join(". "),
          sourceUrl: urlPreferred,
          topics: [],
          politicalParty: null,
          politician: null,
          committee: null,
          metadata: { creator, identifier },
          createdAt: new Date().toISOString(),
        };
      });

      lastSync = new Date().toISOString();
      lastCount = total || docs.length;
      lastStatus = "ok";
      return docs;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende syncfout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    return officieleBekendmakingenAdapter.fetchDocumentById(externalId);
  },

  normalizeDocument(raw) {
    return raw as Document;
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "rijksoverheid",
      name: "Rijksoverheid (via KOOP)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
    };
  },
};
