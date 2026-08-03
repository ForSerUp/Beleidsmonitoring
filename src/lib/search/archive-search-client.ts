import {
  mergeSearchFilters,
  searchDocuments,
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
  sourceUrl: string;
  source: string | null;
  monitoringArea: string | null;
  rank: number;
  contentAvailability?: string;
};

function rowToDocument(row: ArchiveSearchRow): Document {
  const source = (row.source ?? "tweede_kamer") as Document["source"];
  return {
    id: row.id,
    externalId: row.id,
    title: row.title,
    documentType: row.documentType as Document["documentType"],
    publishedAt: row.publishedAt,
    modifiedAt: row.publishedAt,
    organisation: row.organisation as Document["organisation"],
    author: null,
    summary: row.summary ?? "",
    bodyText: row.contentAvailability === "text" ? row.summary : "",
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

export type ArchiveSearchMeta = {
  mode: "fts_archive" | "client_cache" | "fts_legacy";
  note?: string;
};

/**
 * Server-side archive search for the NL dashboard. Falls back to local catalog
 * when archive search is unavailable or the query is empty.
 */
export async function searchArchiveCatalog(
  query: string,
  filters?: Partial<SearchFilters>,
  sort: SortOption = "newest",
): Promise<{ response: SearchResponse; meta: ArchiveSearchMeta }> {
  const trimmed = query.trim();
  if (!trimmed || !hasSupabaseConfig()) {
    return {
      response: EMPTY_SEARCH_RESPONSE,
      meta: { mode: "client_cache", note: "demo of lege query — lokale cache" },
    };
  }

  const params = new URLSearchParams({
    q: trimmed,
    area: "NL",
    limit: "200",
    offset: "0",
    minScore: String(filters?.minimumContextScore ?? 0),
  });

  try {
    const res = await fetch(`/api/search?${params.toString()}`);
    const data = (await res.json()) as {
      ok: boolean;
      mode?: ArchiveSearchMeta["mode"];
      note?: string;
      results?: ArchiveSearchRow[];
    };

    if (!data.ok || !data.results?.length) {
      return {
        response: EMPTY_SEARCH_RESPONSE,
        meta: {
          mode: data.mode ?? "client_cache",
          note: data.note ?? "Geen archieftreffers",
        },
      };
    }

    const documents = data.results.map(rowToDocument);
    const merged = mergeSearchFilters(filters);
    const response = searchDocuments(documents, trimmed, merged, sort);

    return {
      response,
      meta: {
        mode: data.mode ?? "fts_archive",
        note: data.note,
      },
    };
  } catch {
    return {
      response: EMPTY_SEARCH_RESPONSE,
      meta: { mode: "client_cache", note: "Archiefzoeken mislukt" },
    };
  }
}

/** Whether the dashboard should prefer archive search over the local cache. */
export function shouldUseArchiveSearch(query: string): boolean {
  if (isDemoMode() || !hasSupabaseConfig()) return false;
  return query.trim().length > 0;
}
