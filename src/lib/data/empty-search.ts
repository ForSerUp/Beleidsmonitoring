import type { AnalysisData, SearchResponse } from "@/lib/types";

/** Placeholder until the first catalog search finishes (avoids sync work in render). */
export const EMPTY_SEARCH_RESPONSE: SearchResponse = {
  results: [],
  visibleCount: 0,
  totalCount: 0,
  totalUnfiltered: 0,
  groups: [],
  facetCounts: {
    documentTypes: {},
    organisations: {},
    topics: {},
  },
};

export const EMPTY_ANALYSIS: AnalysisData = {
  publicationsPerWeek: [],
  byOrganisation: [],
  byDocumentType: [],
  topTerms: [],
  averageContextScore: 0,
  newDocumentsPerMonitor: [],
  trendPercent: 0,
};
