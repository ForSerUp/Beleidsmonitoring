import { searchDocuments } from "@/lib/search/search-service";
import { getEuDocuments, getEuMonitorById, updateEuMonitor } from "@/lib/eu/store";
import type {
  EuDocumentType,
  EuPolicyArea,
  EuStatus,
  EuropeanInstitution,
  EuropeanSource,
  LegislativeStage,
  Monitor,
  ProcedureType,
  SearchFilters,
  SearchResponse,
  SortOption,
} from "@/lib/types";

/**
 * Builds a `SearchFilters` object scoped to the EU catalog. Reuses the
 * generic `organisations` / `documentTypes` / `topics` fields (typed as
 * unions of NL and EU values) for institutions / EU document types / policy
 * areas — the shared `searchDocuments()` structural filter and scoring logic
 * in `@/lib/search` already handles both transparently.
 */
export interface EuFilterInput {
  dateFrom: string;
  dateTo: string;
  minimumContextScore: number;
  institutions: EuropeanInstitution[];
  documentTypes: EuDocumentType[];
  policyAreas: EuPolicyArea[];
  euSources: EuropeanSource[];
  legislativeStages: LegislativeStage[];
  procedureTypes: ProcedureType[];
  euStatuses: EuStatus[];
  committees: string[];
}

export function buildEuSearchFilters(
  input: EuFilterInput,
): Partial<SearchFilters> {
  return {
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    minimumContextScore: input.minimumContextScore,
    organisations: input.institutions,
    documentTypes: input.documentTypes,
    topics: input.policyAreas,
    politicalParties: [],
    politicians: [],
    committees: input.committees,
    euSources: input.euSources,
    legislativeStages: input.legislativeStages,
    procedureTypes: input.procedureTypes,
    euStatuses: input.euStatuses,
  };
}

/**
 * Searches only the EU catalog (`getEuDocuments()`), never the NL catalog —
 * guarantees NL and EU results are never mixed (acceptance criteria 4/5).
 */
export function searchEuDocuments(
  query: string,
  filters?: Partial<SearchFilters>,
  sort: SortOption = "newest",
): SearchResponse {
  return searchDocuments(getEuDocuments(), query, filters, sort);
}

/** Builds SearchFilters from an EU monitor's saved filter rows. */
export function filtersFromEuMonitor(monitor: Monitor): Partial<SearchFilters> {
  const organisations: EuropeanInstitution[] = [];
  const documentTypes: EuDocumentType[] = [];
  const topics: EuPolicyArea[] = [];
  const committees: string[] = [];
  const euSources: EuropeanSource[] = [];
  const legislativeStages: LegislativeStage[] = [];
  const procedureTypes: ProcedureType[] = [];
  const euStatuses: EuStatus[] = [];

  for (const filter of monitor.filters) {
    switch (filter.filterType) {
      case "organisation":
        organisations.push(filter.filterValue as EuropeanInstitution);
        break;
      case "document_type":
        documentTypes.push(filter.filterValue as EuDocumentType);
        break;
      case "topic":
        topics.push(filter.filterValue as EuPolicyArea);
        break;
      case "committee":
        committees.push(filter.filterValue);
        break;
      case "eu_source":
        euSources.push(filter.filterValue as EuropeanSource);
        break;
      case "legislative_stage":
        legislativeStages.push(filter.filterValue as LegislativeStage);
        break;
      case "procedure_type":
        procedureTypes.push(filter.filterValue as ProcedureType);
        break;
      case "eu_status":
        euStatuses.push(filter.filterValue as EuStatus);
        break;
    }
  }

  return {
    organisations,
    documentTypes,
    topics,
    politicalParties: [],
    politicians: [],
    committees,
    euSources,
    legislativeStages,
    procedureTypes,
    euStatuses,
    minimumContextScore: monitor.minimumContextScore,
  };
}

/**
 * Runs an EU monitor: re-executes its query/filters against the EU catalog
 * and counts documents published since the last check as "new matches".
 * Mirrors `runMonitor()` in `@/lib/data/repository` for the NL side; the
 * caller is responsible for creating the in-app/e-mail notification (via
 * the shared `createNotification()`) so both areas funnel through the same
 * notification pipeline.
 */
export function runEuMonitor(id: string): Monitor | undefined {
  const monitor = getEuMonitorById(id);
  if (!monitor) return undefined;

  const filters = filtersFromEuMonitor(monitor);
  const response = searchEuDocuments(monitor.query, filters, "newest");
  const sinceIso = monitor.lastCheckedAt ?? monitor.createdAt;
  const newMatches = response.results.filter(
    (result) => result.document.publishedAt > sinceIso,
  );

  return updateEuMonitor(id, {
    lastCheckedAt: new Date().toISOString(),
    newMatchCount: newMatches.length,
  });
}
