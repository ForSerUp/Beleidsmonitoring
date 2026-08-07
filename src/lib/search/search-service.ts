import {
  eachWeekOfInterval,
  format,
  parseISO,
  startOfWeek,
} from "date-fns";
import { nl } from "date-fns/locale";
import { hasSearchCriteria, parseQuery } from "@/lib/search/parse-query";
import { highlightText, scoreDocument } from "@/lib/search/score";
import type {
  AnalysisData,
  Document,
  Monitor,
  SearchFilters,
  SearchResponse,
  SearchResult,
  SortOption,
} from "@/lib/types";
import {
  DEFAULT_CONTEXT_SCORE,
  DEFAULT_DATE_FROM,
  DEFAULT_DATE_TO,
} from "@/lib/constants";

const DEFAULT_FILTERS: SearchFilters = {
  dateFrom: DEFAULT_DATE_FROM,
  dateTo: DEFAULT_DATE_TO,
  organisations: [],
  documentTypes: [],
  topics: [],
  politicalParties: [],
  politicians: [],
  committees: [],
  minimumContextScore: DEFAULT_CONTEXT_SCORE,
};

export function mergeSearchFilters(
  filters?: Partial<SearchFilters>,
): SearchFilters {
  return { ...DEFAULT_FILTERS, ...filters };
}

function applyStructuralFilters(
  documents: Document[],
  filters: SearchFilters,
): Document[] {
  const from = filters.dateFrom ? parseISO(filters.dateFrom) : null;
  const to = filters.dateTo
    ? parseISO(
        filters.dateTo.includes("T")
          ? filters.dateTo
          : `${filters.dateTo}T23:59:59.999Z`,
      )
    : null;

  return documents.filter((doc) => {
    if (doc.isHidden) return false;

    const published = parseISO(doc.publishedAt);
    if (from && published < from) return false;
    if (to && published > to) return false;

    if (
      filters.organisations.length > 0 &&
      !filters.organisations.includes(doc.organisation)
    ) {
      return false;
    }
    if (
      filters.documentTypes.length > 0 &&
      !filters.documentTypes.includes(doc.documentType)
    ) {
      return false;
    }
    if (
      filters.topics.length > 0 &&
      !doc.topics.some((topic) => filters.topics.includes(topic))
    ) {
      return false;
    }
    if (
      filters.politicalParties.length > 0 &&
      (!doc.politicalParty ||
        !filters.politicalParties.includes(doc.politicalParty))
    ) {
      return false;
    }
    if (
      filters.politicians.length > 0 &&
      (!doc.politician || !filters.politicians.includes(doc.politician))
    ) {
      return false;
    }
    if (
      filters.committees.length > 0 &&
      (!doc.committee || !filters.committees.includes(doc.committee))
    ) {
      return false;
    }
    // EU-only filters (no-op for NL callers, which never set these).
    if (
      filters.euSources &&
      filters.euSources.length > 0 &&
      !(filters.euSources as string[]).includes(doc.source)
    ) {
      return false;
    }
    if (
      filters.legislativeStages &&
      filters.legislativeStages.length > 0 &&
      (!doc.legislativeStage ||
        !filters.legislativeStages.includes(doc.legislativeStage))
    ) {
      return false;
    }
    if (
      filters.procedureTypes &&
      filters.procedureTypes.length > 0 &&
      (!doc.procedureType || !filters.procedureTypes.includes(doc.procedureType))
    ) {
      return false;
    }
    if (
      filters.euStatuses &&
      filters.euStatuses.length > 0 &&
      (!doc.euStatus || !filters.euStatuses.includes(doc.euStatus))
    ) {
      return false;
    }
    return true;
  });
}

function sortResults(results: SearchResult[], sort: SortOption): SearchResult[] {
  const sorted = [...results];
  switch (sort) {
    case "oldest":
      return sorted.sort((a, b) =>
        a.document.publishedAt.localeCompare(b.document.publishedAt),
      );
    case "context_score":
      return sorted.sort((a, b) => b.contextScore - a.contextScore);
    case "matched_terms":
      return sorted.sort(
        (a, b) =>
          b.matchedTerms.length - a.matchedTerms.length ||
          b.contextScore - a.contextScore,
      );
    case "newest":
    default:
      return sorted.sort((a, b) =>
        b.document.publishedAt.localeCompare(a.document.publishedAt),
      );
  }
}

function groupByDate(results: SearchResult[]) {
  const map = new Map<string, SearchResult[]>();
  for (const result of results) {
    const key = format(parseISO(result.document.publishedAt), "yyyy-MM-dd");
    const list = map.get(key) ?? [];
    list.push(result);
    map.set(key, list);
  }

  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, groupResults]) => ({
      dateKey,
      label: format(parseISO(`${dateKey}T12:00:00.000Z`), "EEEE d MMMM yyyy", {
        locale: nl,
      }).toUpperCase(),
      results: groupResults,
    }));
}

/** Facet tallies for a concrete result set (must match what the list shows). */
export function buildFacets(documents: Document[]): SearchResponse["facetCounts"] {
  const documentTypes: Record<string, number> = {};
  const organisations: Record<string, number> = {};
  const topics: Record<string, number> = {};

  for (const doc of documents) {
    documentTypes[doc.documentType] = (documentTypes[doc.documentType] ?? 0) + 1;
    organisations[doc.organisation] = (organisations[doc.organisation] ?? 0) + 1;
    for (const topic of doc.topics) {
      topics[topic] = (topics[topic] ?? 0) + 1;
    }
  }

  return { documentTypes, organisations, topics };
}

/**
 * Re-project a search response onto a visible result subset (e.g. after
 * client-side hiding). Keeps facetCounts / totalCount in lockstep with the
 * list so the sidebar never claims hits the user cannot open.
 */
export function projectSearchResponse(
  response: SearchResponse,
  results: SearchResult[],
): SearchResponse {
  return {
    ...response,
    results,
    groups: groupByDate(results),
    visibleCount: results.length,
    totalCount: results.length,
    facetCounts: buildFacets(results.map((result) => result.document)),
  };
}

export function searchDocuments(
  documents: Document[],
  query: string,
  filters?: Partial<SearchFilters>,
  sort: SortOption = "newest",
): SearchResponse {
  const merged = mergeSearchFilters(filters);
  const parsed = parseQuery(query);
  const intent = hasSearchCriteria(parsed);
  const structurallyFiltered = applyStructuralFilters(documents, merged);

  const scored: SearchResult[] = [];
  let matchedIgnoringMinScore = 0;

  for (const document of structurallyFiltered) {
    if (!intent) {
      scored.push({
        document,
        contextScore: 50,
        matchedTerms: [],
        explanation: "Geen zoekopdracht — resultaten op basis van filters.",
        snippet: document.summary,
        highlightedSnippet: document.summary,
      });
      matchedIgnoringMinScore += 1;
      continue;
    }

    const score = scoreDocument(document, parsed, {
      organisations: merged.organisations,
      topics: merged.topics,
    });
    if (!score) continue;
    matchedIgnoringMinScore += 1;
    if (score.score < merged.minimumContextScore) continue;

    scored.push({
      document,
      contextScore: score.score,
      matchedTerms: score.matchedTerms,
      explanation: score.explanation,
      snippet: score.snippet,
      highlightedSnippet: score.highlightedSnippet,
    });
  }

  const sorted = sortResults(scored, sort);

  // Facets MUST come from the post-query, post-minimumContextScore set
  // (`sorted`), never from `structurallyFiltered`. The structural slice caused
  // non-zero org/type counts with an empty list (selected ministries, no term
  // hits for queries like "circulair plastic").
  return {
    results: sorted,
    visibleCount: sorted.length,
    totalCount: sorted.length,
    totalUnfiltered: matchedIgnoringMinScore,
    groups: groupByDate(sorted),
    facetCounts: buildFacets(sorted.map((result) => result.document)),
  };
}

export type ArchiveFtsHit = {
  document: Document;
  ftsRank: number;
};

function documentMatchesNegatives(document: Document, negatives: string[]): boolean {
  if (negatives.length === 0) return false;
  const haystack =
    `${document.title} ${document.summary} ${document.bodyText}`.toLowerCase();
  return negatives.some((term) => haystack.includes(term.toLowerCase()));
}

function ftsRankToContextScore(rank: number): number {
  if (!Number.isFinite(rank) || rank <= 0) return 25;
  return Math.min(100, Math.max(15, Math.round(rank * 800 + 20)));
}

/**
 * Trust server FTS ranking — do not re-filter with exact-substring client scoring.
 */
export function searchDocumentsFromArchive(
  hits: ArchiveFtsHit[],
  query: string,
  filters?: Partial<SearchFilters>,
  sort: SortOption = "newest",
): SearchResponse {
  const merged = mergeSearchFilters(filters);
  const parsed = parseQuery(query);
  const allowedIds = new Set(
    applyStructuralFilters(
      hits.map((hit) => hit.document),
      merged,
    ).map((doc) => doc.id),
  );

  const scored: SearchResult[] = [];
  for (const hit of hits) {
    if (!allowedIds.has(hit.document.id)) continue;
    if (documentMatchesNegatives(hit.document, parsed.negatives)) continue;

    const contextScore = ftsRankToContextScore(hit.ftsRank);
    if (contextScore < merged.minimumContextScore) continue;

    const matchedTerms = [
      ...parsed.phrases,
      ...parsed.terms,
      ...parsed.wildcards,
    ];
    const snippetSource =
      hit.document.bodyText || hit.document.summary || hit.document.title;
    const snippet = snippetSource.slice(0, 220).trim();

    scored.push({
      document: hit.document,
      contextScore,
      matchedTerms,
      explanation: "Gevonden via archief-zoekindex (FTS).",
      snippet,
      highlightedSnippet: highlightText(snippet, matchedTerms),
    });
  }

  const sorted = sortResults(scored, sort);
  return {
    results: sorted,
    visibleCount: sorted.length,
    totalCount: sorted.length,
    totalUnfiltered: scored.length,
    groups: groupByDate(sorted),
    facetCounts: buildFacets(sorted.map((result) => result.document)),
  };
}

export function buildAnalysis(
  results: SearchResult[],
  monitors: Monitor[],
): AnalysisData {
  const byWeek = new Map<string, number>();
  const byOrganisation = new Map<string, number>();
  const byType = new Map<string, number>();
  const termCounts = new Map<string, number>();

  for (const result of results) {
    const weekStart = format(
      startOfWeek(parseISO(result.document.publishedAt), { weekStartsOn: 1 }),
      "yyyy-MM-dd",
    );
    byWeek.set(weekStart, (byWeek.get(weekStart) ?? 0) + 1);
    byOrganisation.set(
      result.document.organisation,
      (byOrganisation.get(result.document.organisation) ?? 0) + 1,
    );
    byType.set(
      result.document.documentType,
      (byType.get(result.document.documentType) ?? 0) + 1,
    );
    for (const term of result.matchedTerms) {
      termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
    }
  }

  if (results.length > 0) {
    const newest = parseISO(results[0].document.publishedAt);
    const oldest = parseISO(
      results[results.length - 1].document.publishedAt,
    );
    const start = oldest <= newest ? oldest : newest;
    const end = oldest <= newest ? newest : oldest;
    const weeks = eachWeekOfInterval({ start, end }, { weekStartsOn: 1 });
    for (const week of weeks) {
      const key = format(week, "yyyy-MM-dd");
      if (!byWeek.has(key)) byWeek.set(key, 0);
    }
  }

  const publicationsPerWeek = [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, count]) => ({
      week: format(parseISO(week), "d MMM", { locale: nl }),
      count,
    }));

  const averageContextScore =
    results.length === 0
      ? 0
      : Math.round(
          results.reduce((sum, item) => sum + item.contextScore, 0) /
            results.length,
        );

  const half = Math.ceil(publicationsPerWeek.length / 2) || 1;
  const recent = publicationsPerWeek.slice(-half);
  const previous = publicationsPerWeek.slice(0, -half);
  const recentAvg =
    recent.reduce((sum, item) => sum + item.count, 0) / (recent.length || 1);
  const previousAvg =
    previous.reduce((sum, item) => sum + item.count, 0) /
    (previous.length || 1);
  const trendPercent =
    previousAvg === 0
      ? recentAvg > 0
        ? 100
        : 0
      : Math.round(((recentAvg - previousAvg) / previousAvg) * 100);

  return {
    publicationsPerWeek,
    byOrganisation: [...byOrganisation.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    byDocumentType: [...byType.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    topTerms: [...termCounts.entries()]
      .map(([term, count]) => ({ term, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    averageContextScore,
    newDocumentsPerMonitor: monitors.map((monitor) => ({
      name: monitor.name,
      count: monitor.newMatchCount,
    })),
    trendPercent,
  };
}
