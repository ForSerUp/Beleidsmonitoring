import { executeCellarSparql, parseCellarSparqlRows } from "../src/lib/sources/eu/cellar-sparql";

async function tryQuery(label: string, query: string) {
  console.log("---", label, "---");
  try {
    const res = await executeCellarSparql(query);
    const rows = parseCellarSparqlRows(res);
    console.log("rows:", rows.length);
    for (const r of rows.slice(0, 3)) {
      console.log(JSON.stringify(r));
    }
  } catch (e) {
    console.log("ERR", e instanceof Error ? e.message : e);
  }
}

async function main() {
  await tryQuery(
    "celex filter PC0206",
    `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex WHERE {
  ?work cdm:resource_legal_id_celex ?celex .
  FILTER(CONTAINS(STR(?celex), "52021PC0206"))
  ?work cdm:work_date_document ?date .
  OPTIONAL { ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleEn . FILTER(lang(?titleEn)="en") }
} LIMIT 5`,
  );

  await tryQuery(
    "title AI Act",
    `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex WHERE {
  ?work cdm:work_date_document ?date .
  ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn)="en")
  FILTER(CONTAINS(LCASE(?titleEn), "artificial intelligence act"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
} ORDER BY DESC(?date) LIMIT 5`,
  );

  const url =
    "https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives?language=EN&page=0&size=5&initiativeStatuses=CLOSED&keyword=corporate+sustainability+due+diligence";
  const r = await fetch(url);
  const d = (await r.json()) as {
    initiativeResultDtoPage?: {
      content?: Array<{ id?: number; shortTitle?: string; initiativeStatus?: string }>;
    };
  };
  console.log("--- HYS closed CSDDD ---");
  console.log(
    JSON.stringify(
      d.initiativeResultDtoPage?.content?.slice(0, 3)?.map((x) => ({
        id: x.id,
        title: x.shortTitle,
        status: x.initiativeStatus,
      })),
      null,
      2,
    ),
  );
}

main();
