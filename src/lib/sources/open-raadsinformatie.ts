import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { mapDocumentType, toIsoDate } from "@/lib/sources/normalize";
import {
  isSourceAdapterEnabled,
  resolveSinceDate,
} from "@/lib/archive/config";
import { hashPayload } from "@/lib/archive/hash";
import type { RawSourceRecord, SourcePage } from "@/lib/archive/types";

/**
 * Open Raadsinformatie (ORI) — Elastic search API.
 *
 * GATED: disabled unless SOURCE_ORI_ENABLED=true.
 * Coverage is participation-dependent (not nationwide). Validate licence
 * before production backfill. See docs/research/IMPLEMENTATION_STATUS.md.
 */
const ORI_BASE = "https://api.openraadsinformatie.nl/v1/elastic/";

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "disabled";

type OriHit = {
  id?: string;
  _id?: string;
  name?: string;
  title?: string;
  description?: string;
  text?: string;
  start_date?: string;
  last_discussed_at?: string;
  "@type"?: string | string[];
  organization_id?: string;
};

function isEnabled(): boolean {
  return isSourceAdapterEnabled("open_raadsinformatie", "SOURCE_ORI_ENABLED", false);
}

function pickTitle(hit: OriHit): string {
  return hit.name ?? hit.title ?? hit.description ?? `ORI ${hit.id ?? hit._id ?? "?"}`;
}

function normalizeHit(hit: OriHit): Document {
  const externalId = String(hit.id ?? hit._id ?? crypto.randomUUID());
  const published =
    hit.start_date ?? hit.last_discussed_at ?? new Date().toISOString();
  const types = Array.isArray(hit["@type"])
    ? hit["@type"]
    : hit["@type"]
      ? [hit["@type"]]
      : [];
  return {
    id: `ori-${externalId}`,
    externalId,
    source: "open_raadsinformatie",
    title: pickTitle(hit),
    documentType: mapDocumentType(types[0] ?? "raadsinformatie"),
    publishedAt: toIsoDate(published),
    modifiedAt: toIsoDate(hit.last_discussed_at ?? published),
    organisation: "Algemene Zaken",
    author: null,
    summary: (hit.description ?? hit.text ?? pickTitle(hit)).slice(0, 500),
    bodyText: [hit.description, hit.text, pickTitle(hit)].filter(Boolean).join(". "),
    sourceUrl: `https://openraadsinformatie.nl/${externalId}`,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      organizationId: hit.organization_id ?? null,
      oriType: types[0] ?? null,
      coverageNote: "Deelname afhankelijk — niet landelijk dekkend",
      legalGate: "SOURCE_ORI_ENABLED + human licence approval",
    },
    createdAt: new Date().toISOString(),
  };
}

export async function listOriPage(options: {
  page?: number;
  pageSize?: number;
  since?: string;
}): Promise<{ page: SourcePage; documents: Document[] }> {
  if (!isEnabled()) {
    return {
      page: {
        records: [],
        nextCursor: null,
        upstreamTotal: null,
        hasMore: false,
        watermark: null,
      },
      documents: [],
    };
  }

  const page = options.page ?? 1;
  const pageSize = Math.min(options.pageSize ?? 50, 100);
  const from = (page - 1) * pageSize;
  const since = (options.since ?? resolveSinceDate("open_raadsinformatie") ?? "2024-01-01").slice(0, 10);

  const body = {
    query: {
      bool: {
        must: [{ query_string: { query: "*", default_operator: "and" } }],
        filter: [
          {
            range: {
              start_date: { gte: since },
            },
          },
        ],
      },
    },
    from,
    size: pageSize,
    sort: [{ start_date: { order: "desc", unmapped_type: "date" } }],
  };

  const response = await fetch(ORI_BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    next: { revalidate: 0 },
  });

  if (!response.ok) {
    throw new Error(`ORI HTTP ${response.status}`);
  }

  const json = (await response.json()) as {
    hits?: {
      total?: number | { value?: number };
      hits?: Array<{ _id?: string; _source?: OriHit }>;
    };
  };

  const totalRaw = json.hits?.total;
  const total =
    typeof totalRaw === "number"
      ? totalRaw
      : typeof totalRaw?.value === "number"
        ? totalRaw.value
        : null;

  const hits = (json.hits?.hits ?? []).map((h) => ({
    ...(h._source ?? {}),
    _id: h._id,
    id: h._source?.id ?? h._id,
  }));

  const documents = hits.map(normalizeHit);
  const records: RawSourceRecord[] = hits.map((hit) => ({
    externalId: String(hit.id ?? hit._id),
    rawHash: hashPayload(hit),
    payload: hit,
    contentType: "application/json",
    publishedAt: hit.start_date ?? null,
    modifiedAt: hit.last_discussed_at ?? null,
    title: pickTitle(hit),
  }));

  const hasMore = total != null ? from + hits.length < total : hits.length >= pageSize;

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

export const openRaadsinformatieAdapter: DocumentSourceAdapter = {
  id: "open_raadsinformatie" satisfies DocumentSource,
  name: "Open Raadsinformatie (ORI)",

  async fetchDocuments(params = {}) {
    if (!isEnabled()) {
      lastStatus = "disabled";
      lastError = null;
      return [];
    }
    lastStatus = "syncing";
    lastError = null;
    try {
      const { page, documents } = await listOriPage({
        page: params.page ?? 1,
        since: resolveSinceDate("open_raadsinformatie", params),
      });
      lastSync = new Date().toISOString();
      lastCount = page.upstreamTotal ?? documents.length;
      lastStatus = "ok";
      return documents;
    } catch (error) {
      lastStatus = "error";
      lastError = error instanceof Error ? error.message : "ORI-fout";
      throw error;
    }
  },

  async fetchDocumentById() {
    return null;
  },

  normalizeDocument(raw) {
    return normalizeHit(raw as OriHit);
  },

  async getLastSyncTimestamp() {
    return lastSync;
  },

  getStatus() {
    const enabled = isEnabled();
    return {
      id: "open_raadsinformatie",
      name: "Open Raadsinformatie (ORI)",
      status: enabled ? lastStatus : "disabled",
      lastSyncedAt: lastSync,
      documentCount: lastCount,
      errorMessage: lastError,
      enabled,
      monitoringArea: "NL",
      accessMethod: "Elastic API",
      connectionNote:
        "Feature-flag SOURCE_ORI_ENABLED. Dekking = deelnemende gemeenten (niet landelijk). Juridische/licentie-goedkeuring vereist vóór productie.",
    };
  },
};
