import { executeCellarSparql, parseCellarSparqlRows } from "../src/lib/sources/eu/cellar-sparql";

async function lookupCelex(celex: string) {
  const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:resource_legal_id_celex ?celex .
  FILTER(STR(?celex) = "${celex}")
  ?work cdm:work_date_document ?date .
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleEn . FILTER(lang(?titleEn)="en") }
  OPTIONAL { ?exprNl cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleNl . FILTER(lang(?titleNl)="nl") }
} LIMIT 5`;
  const res = await executeCellarSparql(q);
  return parseCellarSparqlRows(res);
}

const cases = [
  { dossier: "AI Act", com: "52021PC0206", oj: "32024R1689", proc: "2021/0106(COD)" },
  { dossier: "Nature Restoration", com: "52022PC0304", oj: "32024L1999", proc: "2022/0195(COD)" },
  { dossier: "CSDDD (2024 proposal)", com: "52024PC0176", oj: null, proc: "2022/0051(COD)" },
];

async function main() {
  for (const c of cases) {
    console.log("\n===", c.dossier, "===");
    for (const [label, celex] of [
      ["COM", c.com],
      ["OJ", c.oj],
    ] as const) {
      if (!celex) continue;
      try {
        const rows = await lookupCelex(celex);
        console.log(label, celex, "->", rows.length, "rows");
        if (rows[0]) {
          console.log(" ", rows[0].date, rows[0].title?.slice(0, 70));
        }
      } catch (e) {
        console.log(label, "ERR", e instanceof Error ? e.message : e);
      }
    }
  }
}

main().catch(console.error);
