import { searchCatalog } from "@/lib/data/repository";
import {
  mergeSearchFilters,
  searchDocuments,
  searchDocumentsFromArchive,
} from "@/lib/search/search-service";
import type { Document, SearchFilters, SearchResponse, SortOption } from "@/lib/types";
import { EMPTY_SEARCH_RESPONSE } from "@/lib/data/empty-search";
import { hasSupabaseConfig, isDemoMode } from "@/lib/supabase/config";

type ArchiveSearchRow = {
  id: string;
  title: string;
  documentType: string;
  publishedAt: string;
  organisation: string;
  summary: string;
  bodyText?: string;
  sourceUrl: string;
  source: string | null;
  monitoringArea: string | null;
  rank: number;
  contentAvailability?: string;
};

/** Map FTS rows to documents; prefer indexed body_text over summary-only rescoring. */
export function rowToDocument(row: ArchiveSearchRow): Document {
  const source = (row.source ?? "tweede_kamer") as Document["source"];
  const summary = row.summary ?? "";
  const bodyText = row.bodyText?.trim() || summary;
  return {
    id: row.id,
    externalId: row.id,
    title: row.title,
    documentType: row.documentType as Document["documentType"],
    publishedAt: row.publishedAt,
    modifiedAt: row.publishedAt,
    organisation: row.organisation as Document["organisation"],
    author: null,
    summary,
    bodyText,
    sourceUrl: row.sourceUrl,
    source,
    monitoringArea: (row.monitoringArea ?? "NL") as Document["monitoringArea"],
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {},
    createdAt: row.publishedAt,
    isHidden: false,
    isRead: false,
  };
}

function archiveHitsFromRows(rows: ArchiveSearchRow[]) {
  return rows.map((row) => ({
    document: rowToDocument(row),
    ftsRank: row.rank,
  }));
}

function scoreArchiveRows(
  rows: ArchiveSearchRow[],
  query: string,
  filters: Partial<SearchFilters> | undefined,
  sort: SortOption,
  meta: ArchiveSearchMeta,
): SearchResponse {
  const useFtsTrust = meta.mode === "fts_archive";
  const merged = mergeSearchFilters(filters);
  if (useFtsTrust) {
    return {
      ...searchDocumentsFromArchive(archiveHitsFromRows(rows), query, merged, sort),
      ftsTotal: meta.ftsTotal ?? null,
      hasMoreInIndex: meta.hasMoreInIndex ?? false,
      searchMode: meta.mode,
    };
  }
  const documents = rows.map(rowToDocument);
  return mergeArchiveResponses(
    searchDocuments(documents, query, merged, sort),
    meta,
  );
}

export type ArchiveSearchMeta = {
  mode: "fts_archive" | "client_cache" | "fts_legacy";
  note?: string;
  ftsTotal?: number | null;
  hasMoreInIndex?: boolean;
  offset?: number;
  limit?: number;
};

const DEFAULT_ARCHIVE_PAGE_SIZE = 200;

/** Shared page size for archive FTS search + dashboard "load more". */
export const ARCHIVE_PAGE_SIZE = DEFAULT_ARCHIVE_PAGE_SIZE;

function buildArchiveSearchParams(
  query: string,
  filters?: Partial<SearchFilters>,
  offset = 0,
  limit = DEFAULT_ARCHIVE_PAGE_SIZE,
): URLSearchParams {
  const params = new URLSearchParams({
    q: query,
    area: "NL",
    limit: String(limit),
    offset: String(offset),
    minScore: "0",
  });

  if (filters?.dateFrom) {
    params.set("dateFrom", filters.dateFrom);
  }
  if (filters?.dateTo) {
    params.set("dateTo", filters.dateTo);
  }
  if (filters?.organisations?.length) {
    params.set("orgs", filters.organisations.join("|"));
  }

  return params;
}

function fallbackToLocalCatalog(
  query: string,
  filters: Partial<SearchFilters> | undefined,
  sort: SortOption,
  note: string,
): { response: SearchResponse; meta: ArchiveSearchMeta } {
  return {
    response: {
      ...searchCatalog(query, filters, sort),
      searchMode: "client_cache",
    },
    meta: { mode: "client_cache", note },
  };
}

function mergeArchiveResponses(
  base: SearchResponse,
  meta: ArchiveSearchMeta,
): SearchResponse {
  return {
    ...base,
    ftsTotal: meta.ftsTotal ?? null,
    hasMoreInIndex: meta.hasMoreInIndex ?? false,
    searchMode: meta.mode,
  };
}

async function fetchArchiveRows(
  query: string,
  filters: Partial<SearchFilters> | undefined,
  offset: number,
  limit: number,
): Promise<{
  ok: boolean;
  rows: ArchiveSearchRow[];
  meta: ArchiveSearchMeta;
}> {
  const params = buildArchiveSearchParams(query, filters, offset, limit);
  const res = await fetch(`/api/search?${params.toString()}`);
  const data = (await res.json()) as {
    ok: boolean;
    mode?: ArchiveSearchMeta["mode"];
    note?: string;
    results?: ArchiveSearchRow[];
    ftsTotal?: number | null;
    hasMoreInIndex?: boolean;
    offset?: number;
    limit?: number;
  };

  return {
    ok: Boolean(data.ok),
    rows: data.results ?? [],
    meta: {
      mode: data.mode ?? "client_cache",
      note: data.note,
      ftsTotal: data.ftsTotal ?? null,
      hasMoreInIndex: data.hasMoreInIndex ?? false,
      offset: data.offset ?? offset,
      limit: data.limit ?? limit,
    },
  };
}

/**
 * Server-side archive search for the NL dashboard. Falls back to local catalog
 * when archive search is unavailable, empty, or the query is empty.
 */
export async function searchArchiveCatalog(
  query: string,
  filters?: Partial<SearchFilters>,
  sort: SortOption = "newest",
  offset = 0,
): Promise<{ response: SearchResponse; meta: ArchiveSearchMeta }> {
  const trimmed = query.trim();
  if (!trimmed || !hasSupabaseConfig()) {
    return {
      response: EMPTY_SEARCH_RESPONSE,
      meta: { mode: "client_cache", note: "demo of lege query — lokale cache" },
    };
  }

  try {
    const { ok, rows, meta } = await fetchArchiveRows(
      trimmed,
      filters,
      offset,
      DEFAULT_ARCHIVE_PAGE_SIZE,
    );

    if (!ok || !rows.length) {
      if (offset > 0) {
        return {
          response: mergeArchiveResponses(EMPTY_SEARCH_RESPONSE, meta),
          meta,
        };
      }
      // Genuine zero hits from FTS — trust the index; don't hide misses behind cache.
      if (ok && (meta.mode === "fts_archive" || meta.mode === "fts_legacy")) {
        return {
          response: mergeArchiveResponses(EMPTY_SEARCH_RESPONSE, {
            ...meta,
            note: meta.note ?? "Geen FTS-treffers in archiefindex",
          }),
          meta: {
            ...meta,
            note: meta.note ?? "Geen FTS-treffers in archiefindex",
          },
        };
      }
      return fallbackToLocalCatalog(
        trimmed,
        filters,
        sort,
        meta.note ?? "Archiefzoeken niet beschikbaar — lokale catalogus gebruikt",
      );
    }

    const response = scoreArchiveRows(rows, trimmed, filters, sort, meta);

    if (
      response.results.length === 0 &&
      response.totalUnfiltered === 0 &&
      meta.mode !== "fts_archive"
    ) {
      if (offset > 0) {
        return { response, meta };
      }
      return fallbackToLocalCatalog(
        trimmed,
        filters,
        sort,
        "Archieftreffers voldeden niet aan filters — lokale catalogus gebruikt",
      );
    }

    return { response, meta };
  } catch {
    if (offset > 0) {
      return {
        response: EMPTY_SEARCH_RESPONSE,
        meta: { mode: "client_cache", note: "Archiefzoeken mislukt" },
      };
    }
    return fallbackToLocalCatalog(
      trimmed,
      filters,
      sort,
      "Archiefzoeken mislukt — lokale catalogus gebruikt",
    );
  }
}

/** Fetch the next FTS page and merge with existing archive documents. */
export async function fetchNextArchivePage(
  query: string,
  filters: Partial<SearchFilters> | undefined,
  sort: SortOption,
  existingDocuments: Document[],
  nextOffset: number,
): Promise<{ response: SearchResponse; meta: ArchiveSearchMeta }> {
  const trimmed = query.trim();
  const { ok, rows, meta } = await fetchArchiveRows(
    trimmed,
    filters,
    nextOffset,
    DEFAULT_ARCHIVE_PAGE_SIZE,
  );

  if (!ok || !rows.length) {
    return {
      response: mergeArchiveResponses(
        searchDocuments(existingDocuments, trimmed, mergeSearchFilters(filters), sort),
        meta,
      ),
      meta,
    };
  }
  const byId = new Map(existingDocuments.map((doc) => [doc.id, doc]));
  for (const row of rows) {
    const doc = rowToDocument(row);
    byId.set(doc.id, doc);
  }

  const mergedRows = [...rows];
  for (const existing of existingDocuments) {
    if (!mergedRows.some((row) => row.id === existing.id)) {
      mergedRows.push({
        id: existing.id,
        title: existing.title,
        documentType: existing.documentType,
        publishedAt: existing.publishedAt,
        organisation: existing.organisation,
        summary: existing.summary,
        bodyText: existing.bodyText,
        sourceUrl: existing.sourceUrl,
        source: existing.source,
        monitoringArea: existing.monitoringArea ?? "NL",
        rank: 0.05,
      });
    }
  }

  const response = scoreArchiveRows(mergedRows, trimmed, filters, sort, meta);
  return { response, meta };
}

/** Whether the dashboard should prefer archive search over the local cache. */
export function shouldUseArchiveSearch(query: string): boolean {
  if (isDemoMode() || !hasSupabaseConfig()) return false;
  return query.trim().length > 0;
}
