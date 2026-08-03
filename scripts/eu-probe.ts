import { fetchHaveYourSayDocuments } from "../src/lib/sources/eu/have-your-say";
import {
  fetchCellarDocuments,
  executeCellarSparql,
  buildCellarWorksQuery,
  parseCellarSparqlRows,
  CELLAR_RESOURCE_TYPES,
} from "../src/lib/sources/eu/cellar-sparql";

async function main() {
  const hys = await fetchHaveYourSayDocuments();
  console.log("=== HYS ===");
  console.log("count:", hys.length);
  console.log(
    "sample:",
    JSON.stringify(
      hys.slice(0, 3).map((d) => ({
        id: d.externalId,
        title: d.title,
        ref: d.metadata?.reference,
        type: d.documentType,
      })),
      null,
      2,
    ),
  );

  for (const src of ["eur_lex", "cellar", "official_journal"] as const) {
    const docs = await fetchCellarDocuments({ source: src, limit: 50 });
    const sigOnly = docs.filter(
      (d) =>
        /^SIG:/i.test(d.title) ||
        d.title === d.celexNumber ||
        d.title === d.cellarUuid,
    );
    const withTitle = docs.filter(
      (d) =>
        d.titleEn &&
        d.titleEn !== d.celexNumber &&
        !/^SIG:/i.test(d.titleEn),
    );
    const dates = docs.map((d) => d.publishedAt).sort();
    console.log("===", src, "===");
    console.log(
      "count:",
      docs.length,
      "sigOnly:",
      sigOnly.length,
      "realTitle:",
      withTitle.length,
    );
    console.log("dateRange:", dates[0], "-", dates[dates.length - 1]);
    console.log(
      "sample:",
      JSON.stringify(
        docs.slice(0, 5).map((d) => ({
          title: d.title.slice(0, 80),
          celex: d.celexNumber,
          type: d.metadata?.resourceType,
        })),
        null,
        2,
      ),
    );
  }

  const q2020 = buildCellarWorksQuery({
    resourceTypes: CELLAR_RESOURCE_TYPES.eur_lex,
    dateFrom: "2020-01-01",
    limit: 5,
  });
  const r2020 = await executeCellarSparql(q2020);
  console.log("=== EUR-Lex historical 2020 ===");
  console.log(JSON.stringify(parseCellarSparqlRows(r2020), null, 2));

  const qOj = buildCellarWorksQuery({
    resourceTypes: CELLAR_RESOURCE_TYPES.official_journal,
    dateFrom: "2015-01-01",
    limit: 5,
  });
  const rOj = await executeCellarSparql(qOj);
  console.log("=== OJ historical 2015 ===");
  console.log(JSON.stringify(parseCellarSparqlRows(rOj), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
