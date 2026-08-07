import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { officieleBekendmakingenAdapter } from "@/lib/sources/officiele-bekendmakingen";
import { mapOrganisation, toIsoDate } from "@/lib/sources/normalize";
import { attachNlIdentifiersToDocument } from "@/lib/sources/nl-dedup";
import { XMLParser } from "fast-xml-parser";
import { resolveSinceDate } from "@/lib/archive/config";

/**
 * Rijksoverheid document-RSS is verdwenen (2026).
 * Primair: KOOP SRU gefilterd op een expliciete ministeriële creator-lijst
 * (geen losse full-text "ministerie"-query — die veroorzaakte ~10× ruis).
 */

const SRU_BASE = "https://repository.overheid.nl/sru";

/** OWMS creator strings used by KOOP for current ministries. */
export const RIJK_MINISTRY_CREATORS = [
  "Ministerie van Algemene Zaken",
  "Ministerie van Binnenlandse Zaken en Koninkrijksrelaties",
  "Ministerie van Buitenlandse Zaken",
  "Ministerie van Defensie",
  "Ministerie van Economische Zaken",
  "Ministerie van Financiën",
  "Ministerie van Infrastructuur en Waterstaat",
  "Ministerie van Justitie en Veiligheid",
  "Ministerie van Klimaat en Groene Groei",
  "Ministerie van Landbouw, Visserij, Voedselzekerheid en Natuur",
  "Ministerie van Onderwijs, Cultuur en Wetenschap",
  "Ministerie van Sociale Zaken en Werkgelegenheid",
  "Ministerie van Volksgezondheid, Welzijn en Sport",
  "Ministerie van Volkshuisvesting en Ruimtelijke Ordening",
] as const;

const CREATOR_SET = new Set(
  RIJK_MINISTRY_CREATORS.map((c) => c.toLowerCase()),
);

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

export function buildRijksoverheidQuery(since: string): string {
  const creatorClause = RIJK_MINISTRY_CREATORS.map(
    (c) => `dt.creator="${c}"`,
  ).join(" or ");
  return (
    `(c.product-area==officielepublicaties and dt.modified>=${since}` +
    ` and (${creatorClause}))`
  );
}

export function isRijkMinistryCreator(creator: string | null): boolean {
  if (!creator) return false;
  if (CREATOR_SET.has(creator.toLowerCase())) return true;
  // Historical OWMS names still seen in older records.
  const historical = [
    "ministerie van economische zaken en klimaat",
    "ministerie van landbouw, natuur en voedselkwaliteit",
    "ministerie van infrastructuur en milieu",
    "ministerie van volksgezondheid, welzijn en sport",
  ];
  return historical.includes(creator.toLowerCase());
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
      const query = buildRijksoverheidQuery(since);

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

      const docs: Document[] = [];
      for (const [index, record] of records.entries()) {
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
        if (!isRijkMinistryCreator(creator)) continue;

        const modified = pickText(kern.modified);
        const urlPreferred =
          pickText(recordObj.recordData?.gzd?.enrichedData?.preferredUrl) ??
          `https://zoek.officielebekendmakingen.nl/${identifier}.html`;

        docs.push(
          attachNlIdentifiersToDocument({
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
            metadata: {
              creator,
              identifier,
              derivedVia: "koop_sru",
              derivedFilter: "ministry_creator_list",
            },
            createdAt: new Date().toISOString(),
          }),
        );
      }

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
      connectionNote:
        "Afgeleid via KOOP SRU op ministeriële creators (geen document-RSS).",
      accessMethod: "sru",
      reliability: "partial",
    };
  },
};
