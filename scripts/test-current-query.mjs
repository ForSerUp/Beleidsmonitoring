import { buildCellarWorksQuery, parseCellarSparqlRows, executeCellarSparql } from "../src/lib/sources/eu/cellar-sparql.ts";

for (const source of ["eur_lex", "official_journal"]) {
  const q = buildCellarWorksQuery({
    resourceTypes: source === "eur_lex"
      ? ["PROP_DEC", "PROP_REG", "PROP_DIR", "COM", "SWD", "JOIN"]
      : ["SIGN_OJ_ATC", "OJ", "OJ_L", "OJ_C"],
    dateFrom: "2026-07-01",
    limit: 5,
  });
  const response = await executeCellarSparql(q);
  const rows = parseCellarSparqlRows(response);
  console.log(`\n=== ${source} ===`);
  for (const row of rows) {
    console.log({ title: row.title, titleNl: row.titleNl, celex: row.celex, work: row.work.split("/").pop() });
  }
}
