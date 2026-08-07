/**
 * Regression: NL search recall for "circulaire economie" and archive row mapping.
 *
 * Run: npx tsx scripts/test-nl-search-regression.mts
 */
import { rowToDocument } from "../src/lib/search/archive-search-client";
import {
  searchDocuments,
  searchDocumentsFromArchive,
} from "../src/lib/search/search-service";
import type { Document } from "../src/lib/types";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function makeDoc(
  partial: Partial<Document> & Pick<Document, "id" | "title" | "organisation">,
): Document {
  const now = "2026-06-01T12:00:00.000Z";
  return {
    externalId: partial.id,
    source: "demo",
    documentType: "Kamerbrief",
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

function main() {
  const dateFilters = {
    dateFrom: "2025-08-05",
    dateTo: "2026-08-05",
  };

  const catalog: Document[] = [
    makeDoc({
      id: "ce-tk",
      title: "Motie circulaire economie in de landbouw",
      summary: "De Tweede Kamer vraagt aandacht voor circulaire economie.",
      organisation: "Tweede Kamer",
    }),
    makeDoc({
      id: "ce-ez",
      title: "Subsidieregeling verpakkingen",
      summary: "Beleid zonder exacte frase.",
      bodyText: "Maatregelen voor circulair ondernemen.",
      organisation: "Economische Zaken",
    }),
    makeDoc({
      id: "ce-kgg",
      title: "Klimaatnota 2026",
      summary: "Over circulaire economie en grondstoffen.",
      organisation: "Klimaat en Groene Groei",
    }),
    makeDoc({
      id: "unrelated",
      title: "Defensiebegroting",
      summary: "Geen relevante termen.",
      organisation: "Defensie",
    }),
  ];

  // Phrase query should match docs containing exact phrase
  const phraseHits = searchDocuments(
    catalog,
    '"circulaire economie"',
    { ...dateFilters, minimumContextScore: 1 },
    "newest",
  );
  assert(
    phraseHits.results.length >= 2,
    `expected >=2 phrase hits, got ${phraseHits.results.length}`,
  );
  assert(
    phraseHits.results.some((r) => r.document.id === "ce-tk"),
    "Tweede Kamer doc with phrase should match",
  );
  assert(
    phraseHits.results.some((r) => r.document.id === "ce-kgg"),
    "KGG doc with phrase in summary should match",
  );

  // Ministry org filter excludes Tweede Kamer docs
  const ministryOnly = searchDocuments(
    catalog,
    '"circulaire economie"',
    {
      ...dateFilters,
      minimumContextScore: 1,
      organisations: [
        "Economische Zaken",
        "Infrastructuur en Waterstaat",
        "Klimaat en Groene Groei",
      ],
    },
    "newest",
  );
  assert(
    !ministryOnly.results.some((r) => r.document.id === "ce-tk"),
    "TK doc must be excluded by ministry org filter",
  );
  assert(
    ministryOnly.results.some((r) => r.document.id === "ce-kgg"),
    "KGG ministry doc should remain",
  );

  // Tweede Kamer filter includes TK docs
  const kamerOnly = searchDocuments(
    catalog,
    '"circulaire economie"',
    {
      ...dateFilters,
      minimumContextScore: 1,
      organisations: ["Tweede Kamer"],
    },
    "newest",
  );
  assert(
    kamerOnly.results.length === 1 && kamerOnly.results[0]?.document.id === "ce-tk",
    "only TK doc expected with Tweede Kamer filter",
  );

  // Low context score (1) must not block a phrase hit
  const lowScore = searchDocuments(
    catalog,
    '"circulaire economie"',
    { ...dateFilters, minimumContextScore: 1 },
    "newest",
  );
  assert(lowScore.results.length > 0, "score=1 should still return phrase hits");

  // Archive row mapping keeps summary searchable for client rescoring
  const mapped = rowToDocument({
    id: "fts-1",
    title: "Stakeholderbericht PPWR",
    documentType: "Officiële bekendmaking",
    publishedAt: "2026-08-03T00:00:00.000Z",
    organisation: "Economische Zaken",
    summary: "Korte samenvatting zonder exacte frase.",
    bodyText:
      "Eerste regels nieuwe Europese verpakkingswetgeving en circulaire economie in de keten.",
    sourceUrl: "https://example.test/doc",
    source: "rijksoverheid",
    monitoringArea: "NL",
    rank: 0.12,
    contentAvailability: "indexed",
  });
  assert(
    mapped.bodyText.includes("circulaire economie"),
    "indexed FTS rows must keep body_text for display",
  );

  const ftsTrust = searchDocumentsFromArchive(
    [{ document: mapped, ftsRank: 0.12 }],
    '"circulaire economie"',
    { ...dateFilters, minimumContextScore: 1 },
    "newest",
  );
  assert(
    ftsTrust.results.length === 1,
    "FTS-trust path must not drop body-only hits",
  );

  const ftsRescore = searchDocuments(
    [mapped],
    '"circulaire economie"',
    { ...dateFilters, minimumContextScore: 1 },
    "newest",
  );
  assert(
    ftsRescore.results.length === 1,
    "summary/body text should still pass strict rescore when present",
  );

  console.log("ok: NL search regression passed");
}

main();
