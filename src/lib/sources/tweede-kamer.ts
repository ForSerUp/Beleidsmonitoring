import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import {
  mapDocumentType,
  mapOrganisation,
  toIsoDate,
} from "@/lib/sources/normalize";
import { enrichDocumentWithResourceText } from "@/lib/sources/tweede-kamer-resource";

export const TK_ODATA = "https://gegevensmagazijn.tweedekamer.nl/OData/v5";

export interface TkZaakRaw {
  Id?: string;
  Nummer?: string | null;
  Soort?: string | null;
}

export interface TkDocumentRaw {
  Id: string;
  Soort?: string | null;
  Nummer?: string | null;
  Titel?: string | null;
  Onderwerp?: string | null;
  Datum?: string | null;
  Vergaderjaar?: string | null;
  Kamer?: string | null;
  GewijzigdOp?: string | null;
  ApiGewijzigdOp?: string | null;
  Verwijderd?: boolean;
  ContentType?: string | null;
  ContentLength?: number | null;
  /** Populated when fetched with `$expand=Zaak`. */
  Zaak?: TkZaakRaw[] | null;
}

/** Build the URL that serves the raw PDF/bestand for a Tweede Kamer document. */
export function buildTweedeKamerResourceUrl(guid: string): string {
  return `${TK_ODATA}/Document(${guid})/resource`;
}

/**
 * Public kamerstuk page on tweedekamer.nl.
 *
 * Official Open Data FAQ: `id` = Zaak.Nummer, `did` = Document.Nummer
 * (DocumentNummer). Using only `?id={Document.Nummer}` 404s.
 *
 * When Zaak.Nummer is unknown (e.g. SyncFeed), `id=did={Document.Nummer}`
 * still resolves to the correct page (verified live).
 */
export function buildTweedeKamerPublicUrl(options: {
  documentNummer?: string | null;
  zaakNummer?: string | null;
  guid?: string | null;
}): string {
  const documentNummer = options.documentNummer?.trim() || null;
  const zaakNummer = options.zaakNummer?.trim() || null;
  if (documentNummer) {
    const id = zaakNummer || documentNummer;
    return (
      `https://www.tweedekamer.nl/kamerstukken/detail` +
      `?id=${encodeURIComponent(id)}` +
      `&did=${encodeURIComponent(documentNummer)}`
    );
  }
  if (options.guid) {
    return buildTweedeKamerResourceUrl(options.guid);
  }
  return `${TK_ODATA}/Document`;
}

/** True when a stored TK URL is the known-broken `detail?id={D-nummer}` form. */
export function isBrokenTweedeKamerSourceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)tweedekamer\.nl$/i.test(parsed.hostname)) return false;
    if (!/\/kamerstukken\/(?:[^/]+\/)?detail$/i.test(parsed.pathname)) {
      return false;
    }
    if (parsed.searchParams.has("did")) return false;
    const id = parsed.searchParams.get("id") ?? "";
    // Document numbers look like 2026D37642; Zaak numbers like 2026Z16581.
    return /^\d{4}D\d+$/i.test(id);
  } catch {
    return false;
  }
}

/**
 * Fix stored TK source URLs on read using metadata.nummer / zaakNummer
 * so existing catalog rows work without a full re-sync.
 */
export function resolveTweedeKamerSourceUrl(input: {
  sourceUrl: string;
  externalId: string;
  metadata?: Record<string, unknown> | null;
}): string {
  const metadata = input.metadata ?? {};
  const nummer =
    typeof metadata.nummer === "string" ? metadata.nummer : null;
  const zaakNummer =
    typeof metadata.zaakNummer === "string" ? metadata.zaakNummer : null;

  if (nummer) {
    return buildTweedeKamerPublicUrl({
      documentNummer: nummer,
      zaakNummer,
      guid: input.externalId,
    });
  }

  if (isBrokenTweedeKamerSourceUrl(input.sourceUrl) && input.externalId) {
    return buildTweedeKamerResourceUrl(input.externalId);
  }

  return input.sourceUrl;
}

function pickZaakNummer(raw: TkDocumentRaw): string | null {
  const zaken = raw.Zaak;
  if (!Array.isArray(zaken) || zaken.length === 0) return null;
  const nummer = zaken[0]?.Nummer?.trim();
  return nummer || null;
}

interface ODataResponse {
  value?: TkDocumentRaw[];
  "@odata.count"?: number;
}

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "idle";

export function normalizeTweedeKamerDocument(raw: TkDocumentRaw): Document {
  const title =
    raw.Titel?.trim() ||
    raw.Onderwerp?.trim() ||
    `Document ${raw.Nummer ?? raw.Id}`;
  const summary = raw.Onderwerp?.trim() || title;
  const publishedAt = toIsoDate(raw.Datum ?? raw.GewijzigdOp);
  const modifiedAt = toIsoDate(
    raw.ApiGewijzigdOp ?? raw.GewijzigdOp ?? raw.Datum,
  );
  const zaakNummer = pickZaakNummer(raw);

  return {
    id: `tk-${raw.Id}`,
    externalId: raw.Id,
    source: "tweede_kamer",
    title,
    documentType: mapDocumentType(raw.Soort),
    publishedAt,
    modifiedAt,
    organisation: mapOrganisation(raw.Kamer, "Tweede Kamer"),
    author: null,
    summary,
    bodyText: [raw.Soort, raw.Nummer, raw.Vergaderjaar, summary]
      .filter(Boolean)
      .join(". "),
    sourceUrl: buildTweedeKamerPublicUrl({
      documentNummer: raw.Nummer,
      zaakNummer,
      guid: raw.Id,
    }),
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      nummer: raw.Nummer ?? null,
      zaakNummer,
      soort: raw.Soort ?? null,
      vergaderjaar: raw.Vergaderjaar ?? null,
      kamer: raw.Kamer ?? null,
      contentType: raw.ContentType ?? null,
      contentLength: raw.ContentLength ?? null,
    },
    createdAt: new Date().toISOString(),
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 0 },
  });
  if (!response.ok) {
    throw new Error(`Tweede Kamer API HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

export const tweedeKamerAdapter: DocumentSourceAdapter = {
  id: "tweede_kamer" satisfies DocumentSource,
  name: "Tweede Kamer Open Data",

  async fetchDocuments(params = {}) {
    lastStatus = "syncing";
    lastError = null;
    try {
      const top = 100;
      const skip = Math.max(0, ((params.page ?? 1) - 1) * top);
      const filters = ["Verwijderd eq false"];
      if (params.dateFrom) {
        filters.push(`Datum ge ${params.dateFrom}`);
      }
      if (params.dateTo) {
        filters.push(`Datum le ${params.dateTo}`);
      }
      if (params.since) {
        filters.push(`ApiGewijzigdOp ge ${params.since}`);
      }
      const filter = filters.join(" and ");
      const url =
        `${TK_ODATA}/Document?$filter=${encodeURIComponent(filter)}` +
        `&$expand=Zaak&$orderby=Datum%20desc&$top=${top}&$skip=${skip}&$count=true`;

      const data = await fetchJson<ODataResponse>(url);
      const docs = (data.value ?? []).map(normalizeTweedeKamerDocument);
      lastSync = new Date().toISOString();
      lastCount = data["@odata.count"] ?? docs.length;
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
    const data = await fetchJson<TkDocumentRaw>(
      `${TK_ODATA}/Document(${externalId})?$expand=Zaak`,
    );
    if (data.Verwijderd) return null;
    const doc = normalizeTweedeKamerDocument(data);
    return enrichDocumentWithResourceText(doc);
  },

  normalizeDocument(raw) {
    return normalizeTweedeKamerDocument(raw as TkDocumentRaw);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    return {
      id: "tweede_kamer",
      name: "Tweede Kamer Open Data",
      status: lastStatus,
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled: true,
    };
  },
};

/**
 * Laat de gedeelde syncstatus van deze adapter zien dat een externe strategie
 * (bijv. de SyncFeed-adapter) net succesvol heeft gesynchroniseerd, zodat
 * `getStatus()` altijd de laatst gebruikte strategie weerspiegelt.
 */
export function reportExternalSync(count: number, timestamp: string): void {
  lastSync = timestamp;
  lastCount = count;
  lastStatus = "ok";
  lastError = null;
}

/** Laat de gedeelde syncstatus een fout van een externe strategie zien. */
export function reportExternalSyncError(message: string): void {
  lastStatus = "error";
  lastError = message;
}
