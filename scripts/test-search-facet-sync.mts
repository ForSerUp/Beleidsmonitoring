/**
 * Regression: facet counts must stay in sync with the visible result list.
 *
 * Reproduces the NL "circulair plastic" inconsistency:
 * - org/date structural filters yield docs
 * - query matches none of them (or all fall below min score)
 * - sidebar must NOT keep non-zero org/type facets while the list is empty
 *
 * Run: npx tsx scripts/test-search-facet-sync.mts
 */
import {
  buildFacets,
  projectSearchResponse,
  searchDocuments,
} from "../src/lib/search/search-service";
import { parseQuery } from "../src/lib/search/parse-query";
import type { Document, SearchResult } from "../src/lib/types";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function makeDoc(partial: Partial<Document> & Pick<Document, "id" | "title" | "organisation" | "documentType">): Document {
  const now = "2026-06-01T12:00:00.000Z";
  return {
    externalId: partial.id,
    source: "demo",
    publishedAt: now,
    modifiedAt: now,
    author: null,
    summary: partial.summary ?? "",
    bodyText: partial.bodyText ?? "",
    sourceUrl: "https://example.test",
    topics: partial.topics ?? [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {},
    createdAt: now,
    ...partial,
  };
}

function facetTotal(facets: ReturnType<typeof buildFacets>): number {
  return Object.values(facets.documentTypes).reduce((sum, n) => sum + n, 0);
}

function main() {
  const catalog: Document[] = [
    makeDoc({
      id: "ez-1",
      title: "Subsidieregeling verpakkingen",
      summary: "Beleid zonder zoekterm.",
      organisation: "Economische Zaken",
      documentType: "Internetconsultatie",
    }),
    makeDoc({
      id: "ez-2",
      title: "Circulair plastic in de industrie",
      summary: "Maatregelen voor circulair plastic.",
      bodyText: "circulair plastic recycling",
      organisation: "Economische Zaken",
      documentType: "Kamerbrief",
    }),
    makeDoc({
      id: "ienw-1",
      title: "Waterbeheer 2026",
      summary: "Geen relevante termen.",
      organisation: "Infrastructuur en Waterstaat",
      documentType: "Beleidsnota",
    }),
    makeDoc({
      id: "kgg-1",
      title: "Klimaatnota",
      summary: "Algemene klimaattekst.",
      organisation: "Klimaat en Groene Groei",
      documentType: "Officiële bekendmaking",
    }),
    makeDoc({
      id: "tk-1",
      title: "Motie over plastic recycling",
      summary: "Tweede Kamer vraagt aandacht voor circulair plastic.",
      organisation: "Tweede Kamer",
      documentType: "Motie",
    }),
  ];

  const dateFilters = {
    dateFrom: "2026-01-01",
    dateTo: "2026-12-31",
  };

  // --- Case A: structural org slice has docs, query matches none ---
  // Old bug: facets from structurallyFiltered → non-zero while results=0.
  const structuralOnly = catalog.filter((d) =>
    ["ez-1", "ienw-1", "kgg-1"].includes(d.id),
  );
  const bugShape = searchDocuments(
    structuralOnly,
    "circulair plastic",
    { ...dateFilters, minimumContextScore: 3 },
    "newest",
  );
  assert(bugShape.results.length === 0, "expected 0 results for non-matching slice");
  assert(bugShape.totalUnfiltered === 0, "expected no term matches either");
  assert(
    facetTotal(bugShape.facetCounts) === 0,
    `facets must be empty when results are empty, got ${JSON.stringify(bugShape.facetCounts)}`,
  );
  const structuralFacets = buildFacets(structuralOnly);
  assert(facetTotal(structuralFacets) === 3, "precondition: structural slice has 3 docs");
  assert(
    facetTotal(bugShape.facetCounts) !== facetTotal(structuralFacets),
    "facets must not equal the pre-query structural set",
  );

  // --- Case B: contextscore threshold drops all hits; facets follow post-threshold ---
  const lowHits = searchDocuments(
    catalog,
    "circulair plastic",
    { ...dateFilters, minimumContextScore: 100 },
    "newest",
  );
  assert(lowHits.results.length === 0, "threshold 100 should drop all hits");
  assert(lowHits.totalUnfiltered > 0, "term matches must still be counted");
  assert(
    facetTotal(lowHits.facetCounts) === 0,
    "facets must ignore below-threshold matches",
  );

  // --- Case C: same query with low threshold → facets == result docs ---
  const hits = searchDocuments(
    catalog,
    "circulair plastic",
    { ...dateFilters, minimumContextScore: 3 },
    "newest",
  );
  assert(hits.results.length >= 2, "expected TK + EZ hits with OR terms");
  assert(
    facetTotal(hits.facetCounts) === hits.results.length,
    "documentType facet total must equal result count",
  );
  for (const result of hits.results) {
    const org = result.document.organisation;
    assert(
      (hits.facetCounts.organisations[org] ?? 0) > 0,
      `org facet missing for listed result ${org}`,
    );
  }

  // --- Case D: projectSearchResponse keeps sync after hiding ---
  const visible = hits.results.slice(0, 1);
  const projected = projectSearchResponse(hits, visible as SearchResult[]);
  assert(projected.results.length === 1, "projected visible count");
  assert(
    facetTotal(projected.facetCounts) === 1,
    "projected facets must match visible results",
  );
  assert(projected.totalCount === 1, "projected totalCount must match");

  // --- Case E: multi-word query is OR within a group (not silently AND) ---
  const parsed = parseQuery("circulair plastic");
  assert(parsed.groups.length === 1, "single OR-group for bare terms");
  assert(
    parsed.groups[0]?.terms.includes("circulair") &&
      parsed.groups[0]?.terms.includes("plastic"),
    "both terms in same group",
  );
  const plasticOnly = searchDocuments(
    [
      makeDoc({
        id: "p-only",
        title: "Plastic verpakkingen",
        summary: "Alleen plastic, geen circulair.",
        organisation: "Economische Zaken",
        documentType: "Kamerbrief",
      }),
    ],
    "circulair plastic",
    { ...dateFilters, minimumContextScore: 0 },
  );
  assert(
    plasticOnly.results.length === 1,
    "OR semantics: one term is enough (not too strict)",
  );

  console.log("ok: search facet sync regressions passed");
}

main();
