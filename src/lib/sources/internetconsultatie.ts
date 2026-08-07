import { XMLParser } from "fast-xml-parser";
import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  mapOrganisation,
  toIsoDate,
} from "@/lib/sources/normalize";

const IC_REST = "https://www.internetconsultatie.nl/rest/openconsultaties/";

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

interface IcConsultatie {
  titel?: string;
  url?: string;
  startdatum?: string;
  einddatum?: string;
  departementen?: { departement?: string | string[] };
}

function slugFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    const parts = path.split("/").filter(Boolean);
    return parts[parts.length - 1] ?? crypto.randomUUID();
  } catch {
    return crypto.randomUUID();
  }
}

function normalizeConsultatie(item: IcConsultatie): Document {
  const title = item.titel?.trim() || "Internetconsultatie";
  const url = item.url?.trim() || "https://www.internetconsultatie.nl/";
  const externalId = slugFromUrl(url);
  const departments = asArray(item.departementen?.departement);
  const org = mapOrganisation(departments[0] ?? null, "Algemene Zaken");
  const publishedAt = toIsoDate(item.startdatum);

  return {
    id: `ic-${externalId}`,
    externalId,
    source: "internetconsultatie",
    title,
    documentType: "Internetconsultatie",
    publishedAt,
    modifiedAt: toIsoDate(item.einddatum ?? item.startdatum),
    organisation: org,
    author: departments.join(", ") || null,
    summary: `Open consultatie${departments.length ? ` (${departments.join(", ")})` : ""}. Sluitingsdatum: ${item.einddatum ?? "onbekend"}. Alleen open consultaties worden gesynchroniseerd.`,
    bodyText: [
      title,
      departments.join(", "),
      `Start: ${item.startdatum ?? "?"}`,
      `Einde: ${item.einddatum ?? "?"}`,
      "internetconsultatie",
      "open consultatie",
    ]
      .filter(Boolean)
      .join(". "),
    sourceUrl: url,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      startdatum: item.startdatum ?? null,
      einddatum: item.einddatum ?? null,
      departementen: departments.join(", "),
      coverageNote: "Alleen open consultaties — geen gesloten historiek",
      openOnly: true,
    },
    createdAt: new Date().toISOString(),
  };
}

export const internetconsultatieAdapter: DocumentSourceAdapter = {
  id: "internetconsultatie" satisfies DocumentSource,
  name: "Internetconsultatie (alleen open)",

  async fetchDocuments() {
    lastStatus = "syncing";
    lastError = null;
    try {
      const response = await fetch(IC_REST, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`Internetconsultatie HTTP ${response.status}`);
      }
      const xml = await response.text();
      const parsed = parser.parse(xml) as {
        consultaties?: { consultatie?: IcConsultatie | IcConsultatie[] };
      };
      const items = asArray(parsed.consultaties?.consultatie);
      const docs = items.map(normalizeConsultatie);
      lastSync = new Date().toISOString();
      lastCount = docs.length;
      lastStatus = "ok";
      return docs;
    } catch (error) {
      lastStatus = "error";
      lastError =
        error instanceof Error ? error.message : "Onbekende IC-fout";
      throw error;
    }
  },

  async fetchDocumentById(externalId) {
    const docs = await this.fetchDocuments();
    return docs.find((doc) => doc.externalId === externalId) ?? null;
  },

  normalizeDocument(raw) {
    return normalizeConsultatie(raw as IcConsultatie);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "internetconsultatie",
      name: "Internetconsultatie (alleen open)",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
      connectionNote:
        "Alleen open consultaties via REST — geen gesloten historiek of bijlagen.",
      accessMethod: "rest",
      reliability: "partial",
    };
  },
};
