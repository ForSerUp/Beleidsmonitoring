import { executeCellarSparql, parseCellarSparqlRows } from "../src/lib/sources/eu/cellar-sparql";

/** PoC: trace 3 real EU dossiers via live APIs. */
const DOSSIERS = [
  {
    name: "Corporate Sustainability Due Diligence (CSDDD)",
    procedureId: "2022/0051(COD)",
    comCelex: "52024PC0176",
    hysKeywords: ["due diligence", "supply chain"],
  },
  {
    name: "AI Act",
    procedureId: "2021/0106(COD)",
    comCelex: "52021PC0206",
    hysKeywords: ["artificial intelligence"],
  },
  {
    name: "Nature Restoration Law",
    procedureId: "2022/0195(COD)",
    comCelex: "52022PC0304",
    hysKeywords: ["nature restoration"],
  },
];

async function searchHys(keyword: string) {
  const url = `https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives?language=EN&page=0&size=20&initiativeStatuses=ACTIVE,CLOSED,PLANNED&keyword=${encodeURIComponent(keyword)}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const data = (await res.json()) as {
    initiativeResultDtoPage?: { content?: Array<{ id?: number; shortTitle?: string; reference?: string; initiativeStatus?: string }> };
  };
  return data.initiativeResultDtoPage?.content ?? [];
}

async function searchCelex(celex: string) {
  const query = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:resource_legal_id_celex "${celex}" .
  ?work cdm:work_date_document ?date .
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
}
LIMIT 5`.trim();
  const res = await executeCellarSparql(query);
  return parseCellarSparqlRows(res);
}

async function searchProcedure(procedureId: string) {
  const query = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex ?proc WHERE {
  ?proc cdm:resource_legal_id_procedure "${procedureId}" .
  ?work cdm:work_part_of_procedure ?proc .
  ?work cdm:work_date_document ?date .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
}
ORDER BY DESC(?date)
LIMIT 15`.trim();
  const res = await executeCellarSparql(query);
  return parseCellarSparqlRows(res);
}

async function main() {
  for (const dossier of DOSSIERS) {
    console.log("\n==========", dossier.name, "==========");
    console.log("Procedure:", dossier.procedureId, "| COM CELEX:", dossier.comCelex);

    const hysResults = [];
    for (const kw of dossier.hysKeywords) {
      const hits = await searchHys(kw);
      hysResults.push(...hits);
    }
    const uniqueHys = [...new Map(hysResults.map((h) => [h.id, h])).values()];
    console.log("\nHYS hits:", uniqueHys.length);
    uniqueHys.slice(0, 5).forEach((h) =>
      console.log(" -", h.id, h.shortTitle?.slice(0, 70), "|", h.initiativeStatus),
    );

    const celexRows = await searchCelex(dossier.comCelex);
    console.log("\nCOM CELEX lookup:", celexRows.length, "works");
    celexRows.forEach((r) =>
      console.log(" -", r.date, r.celex, r.title?.slice(0, 70)),
    );

    const procRows = await searchProcedure(dossier.procedureId);
    console.log("\nProcedure-linked works:", procRows.length);
    procRows.slice(0, 8).forEach((r) =>
      console.log(" -", r.date, r.celex ?? "(no celex)", r.title?.slice(0, 60) ?? "(no title)"),
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
