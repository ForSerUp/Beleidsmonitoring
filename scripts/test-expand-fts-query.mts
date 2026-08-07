/**
 * Unit tests for FTS query expansion.
 *
 * Run: npx tsx scripts/test-expand-fts-query.mts
 */
import { expandFtsQuery } from "../src/lib/search/expand-fts-query";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function main() {
  const ce = expandFtsQuery("circulaire economie");
  assert(ce.includes("circulair"), "CE pack adds circulair");
  assert(ce.includes("circulariteit"), "CE pack adds circulariteit");
  assert(ce.includes("economisch"), "CE pack adds economisch");
  assert(ce.includes(" or "), "synonyms use websearch OR syntax");
  assert(!ce.includes("|"), "pipe+parens syntax is avoided");
  assert(!ce.includes("hergebruik"), "broad CE terms kept out of expand pack");
  assert(!ce.includes("grondstoffen"), "broad economy terms kept out of expand pack");

  const andGroups = expandFtsQuery("circulair AND plastic");
  assert(andGroups.includes("plastic"), "second AND group preserved");
  assert(andGroups.split(" ").length >= 2, "AND groups separated");

  const orGroup = expandFtsQuery("circulair | biobased");
  assert(orGroup.includes("circulair") && orGroup.includes("biobased"), "OR group kept");

  const phrase = expandFtsQuery('"circulaire economie"');
  assert(phrase.includes('"circulaire economie"'), "quoted phrase preserved");

  console.log("ok: expand-fts-query passed");
}

main();
