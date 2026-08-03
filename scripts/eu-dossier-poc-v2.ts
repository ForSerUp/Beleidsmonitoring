import { executeCellarSparql, parseCellarSparqlRows } from "../src/lib/sources/eu/cellar-sparql";

async function lookupCelex(celex: string) {
  const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:resource_legal_id_celex ?celex .
  FILTER(STR(?celex) = "${celex}")
  ?work cdm:work_date_document ?date .
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleEn . FILTER(lang(?titleEn)="en") }
} LIMIT 3`;
  return parseCellarSparqlRows(await executeCellarSparql(q));
}

async function lookupProcedure(procedureId: string) {
  const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?titleEn ?celex WHERE {
  ?proc cdm:resource_legal_id_procedure "${procedureId}" .
  ?work cdm:work_part_of_procedure ?proc .
  ?work cdm:work_date_document ?date .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?expr cdm:expression_belongs_to_work ?work ; cdm:expression_title ?titleEn . FILTER(lang(?titleEn)="en") }
}
ORDER BY DESC(?date)
LIMIT 20`;
  return parseCellarSparqlRows(await executeCellarSparql(q));
}

async function fetchHysInitiative(id: number) {
  // brpapi has no per-initiative JSON endpoint; search all statuses and match by id.
  for (const status of ["ACTIVE", "CLOSED", "PLANNED"] as const) {
    const url = `https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives?language=EN&page=0&size=100&initiativeStatuses=${status}`;
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) continue;
    const payload = (await r.json()) as {
      initiativeResultDtoPage?: {
        content?: Array<{
          id?: number;
          shortTitle?: string;
          reference?: string;
          initiativeStatus?: string;
          foreseenActType?: string;
        }>;
      };
    };
    const hit = payload.initiativeResultDtoPage?.content?.find((i) => i.id === id);
    if (hit) {
      return {
        id,
        found: true,
        statusFilter: status,
        shortTitle: hit.shortTitle,
        reference: hit.reference,
        initiativeStatus: hit.initiativeStatus,
        foreseenActType: hit.foreseenActType,
        sourceUrl: `https://ec.europa.eu/info/law/better-regulation/have-your-say/initiatives/${id}-EN`,
      };
    }
  }
  return { id, found: false };
}

const DOSSIERS = [
  {
    name: "CSDDD (herziening)",
    procedureId: "2022/0051(COD)",
    comCelex: "52024PC0176",
    hysId: 13668,
    policy: "ketenverantwoordelijkheid",
  },
  {
    name: "AI Act",
    procedureId: "2021/0106(COD)",
    comCelex: "52021PC0206",
    hysId: 12538,
    policy: "kunstmatige intelligentie",
    ojCelex: "32024R1689",
  },
  {
    name: "Nature Restoration Law",
    procedureId: "2022/0195(COD)",
    comCelex: "52022PC0304",
    hysId: 14803,
    policy: "biodiversiteit",
    ojCelex: "32024L1999",
  },
];

async function main() {
  for (const d of DOSSIERS) {
    console.log("\n==========", d.name, "==========");
    const hys = await fetchHysInitiative(d.hysId);
    console.log("HYS initiative:", JSON.stringify(hys, null, 2));

    const com = await lookupCelex(d.comCelex);
    console.log("COM CELEX", d.comCelex, ":", com.length, "works");
    com.forEach((r) => console.log(" ", r.date, r.celex, r.title?.slice(0, 65)));

    if ("ojCelex" in d && d.ojCelex) {
      const oj = await lookupCelex(d.ojCelex);
      console.log("OJ CELEX", d.ojCelex, ":", oj.length, "works");
      oj.forEach((r) => console.log(" ", r.date, r.celex, r.title?.slice(0, 65)));
    }

    const proc = await lookupProcedure(d.procedureId);
    console.log("Procedure", d.procedureId, ":", proc.length, "linked works");
    proc.slice(0, 6).forEach((r) =>
      console.log(" ", r.date, r.celex ?? "(no celex)", r.title?.slice(0, 55) ?? "(no title)"),
    );
  }
}

main().catch(console.error);
