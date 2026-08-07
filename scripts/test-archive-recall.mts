/**
 * Regression: archive text quality + breadth config gates + extract success heuristics.
 *
 * Run: npx tsx scripts/test-archive-recall.mts
 */
import {
  bodyLooksSubstantive,
  extractLooksSuccessful,
  hasResourceExtractFlag,
  isPermanentExtractSkip,
} from "../src/lib/archive/text-quality";
import {
  BREADTH_SOURCE_GATES,
  isBreadthSourceEnabled,
} from "../src/lib/archive/breadth-config";
import {
  isArchiveSearchEnabled,
  NL_BACKFILL_SOURCE_ORDER,
} from "../src/lib/archive/config";
import { documentNeedsTextExtract } from "../src/lib/archive/jobs/backfill";
import { oepCandidateUrls } from "../src/lib/sources/koop-text-extract";
import type { Document } from "../src/lib/types";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function makeDoc(partial: Partial<Document> & Pick<Document, "id" | "source">): Document {
  const now = "2026-06-01T12:00:00.000Z";
  return {
    externalId: partial.id,
    title: "Test",
    documentType: "Kamerbrief",
    publishedAt: now,
    modifiedAt: now,
    organisation: "Tweede Kamer",
    author: null,
    summary: "",
    bodyText: "",
    sourceUrl: "https://example.test",
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {},
    createdAt: now,
    ...partial,
  };
}

function main() {
  assert(!bodyLooksSubstantive("Kamerbrief. Economische Zaken. Titel."), "metadata stub rejected");
  assert(
    bodyLooksSubstantive(
      "Deze nota beschrijft circulaire economie en grondstoffen in detail met maatregelen voor verpakkingen, recycling en hergebruik in de hele keten voor bedrijven en overheden.",
    ),
    "substantive body accepted",
  );
  assert(
    hasResourceExtractFlag({ textExtractedAt: "2026-01-01T00:00:00.000Z" }),
    "extract flag detected",
  );

  // TK sets resourceProcessedAt even on failure — must NOT count as success alone.
  assert(
    !extractLooksSuccessful(
      {
        resourceProcessedAt: "2026-01-01T00:00:00.000Z",
        resourceExtracted: false,
        resourceNote: "PDF leverde geen tekst op",
      },
      "Korte stub titel.",
    ),
    "TK failure with resourceProcessedAt must not look successful",
  );
  assert(
    extractLooksSuccessful(
      { resourceExtracted: true, resourceProcessedAt: "2026-01-01T00:00:00.000Z" },
      "x".repeat(200),
    ),
    "resourceExtracted=true is success",
  );
  assert(
    isPermanentExtractSkip(
      {
        resourceExtracted: false,
        resourceNote: "Binaire bijlage (image/png) gekoppeld; automatische tekstextractie wordt hiervoor niet ondersteund.",
      },
      false,
    ),
    "binary unsupported is permanent skip",
  );

  assert(
    NL_BACKFILL_SOURCE_ORDER[0] === "tweede_kamer" &&
      NL_BACKFILL_SOURCE_ORDER.includes("officiele_bekendmakingen") &&
      NL_BACKFILL_SOURCE_ORDER.includes("bwb"),
    "backfill order includes TK/OEP/BWB",
  );

  for (const gate of BREADTH_SOURCE_GATES) {
    assert(typeof isBreadthSourceEnabled(gate) === "boolean", `${gate.id} gate resolves`);
  }

  const oepDoc = makeDoc({
    id: "stcrt-2026-1",
    source: "officiele_bekendmakingen",
    sourceUrl: "https://zoek.officielebekendmakingen.nl/stcrt-2026-1.html",
    metadata: { identifier: "stcrt-2026-1" },
  });
  const urls = oepCandidateUrls(oepDoc);
  assert(urls.some((u) => u.endsWith(".xml")), "OEP candidates include .xml");
  assert(urls.some((u) => u.endsWith(".pdf")), "OEP candidates include .pdf");

  assert(
    documentNeedsTextExtract(
      makeDoc({
        id: "tk-1",
        source: "tweede_kamer",
        metadata: { contentType: "application/pdf" },
      }),
    ),
    "TK with contentType needs extract",
  );
  assert(
    !documentNeedsTextExtract(
      makeDoc({
        id: "tk-2",
        source: "tweede_kamer",
        bodyText: "x".repeat(200),
        metadata: {
          contentType: "application/pdf",
          resourceExtracted: true,
          resourceProcessedAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    ),
    "already extracted TK skipped",
  );

  // Search flag resolves without throwing (pipeline default off in unit env).
  assert(typeof isArchiveSearchEnabled() === "boolean", "archive search flag resolves");

  console.log("ok: archive recall regressions passed");
}

main();
