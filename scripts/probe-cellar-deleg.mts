const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT DISTINCT ?rtype (COUNT(?work) AS ?n) WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2024-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(
    CONTAINS(LCASE(STR(?rtype)), "deleg") ||
    CONTAINS(LCASE(STR(?rtype)), "impl") ||
    CONTAINS(LCASE(STR(?rtype)), "work_prog") ||
    CONTAINS(LCASE(STR(?rtype)), "cwp")
  )
}
GROUP BY ?rtype
ORDER BY DESC(?n)
LIMIT 50
`.trim();

const url =
  "https://publications.europa.eu/webapi/rdf/sparql?query=" +
  encodeURIComponent(q) +
  "&format=application/json";

const res = await fetch(url, {
  headers: { Accept: "application/json" },
  signal: AbortSignal.timeout(60_000),
});
console.log("HTTP", res.status);
const json = (await res.json()) as {
  results?: { bindings?: Array<Record<string, { value?: string }>> };
};
for (const row of json.results?.bindings ?? []) {
  console.log(`${row.n?.value}\t${row.rtype?.value}`);
}

// Also: any DELEG-ish works with titles in last 2y via alternate filters
const q2 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2025-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(CONTAINS(LCASE(STR(?rtype)), "deleg"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
}
ORDER BY DESC(?date)
LIMIT 10
`.trim();

const res2 = await fetch(
  "https://publications.europa.eu/webapi/rdf/sparql?query=" +
    encodeURIComponent(q2) +
    "&format=application/json",
  { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(60_000) },
);
const json2 = (await res2.json()) as {
  results?: { bindings?: unknown[] };
};
console.log("\nDELEG sample bindings:", json2.results?.bindings?.length ?? 0);
console.log(JSON.stringify(json2.results?.bindings?.slice(0, 3), null, 2));

const q3 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2023-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(?rtype = <http://publications.europa.eu/resource/authority/resource-type/COM>
      || ?rtype = <http://publications.europa.eu/resource/authority/resource-type/ANN>)
  ?expr cdm:expression_belongs_to_work ?work ;
        cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(
    CONTAINS(LCASE(?titleEn), "work programme") ||
    CONTAINS(LCASE(?titleEn), "work program") ||
    CONTAINS(LCASE(?titleEn), "commission work")
  )
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
}
ORDER BY DESC(?date)
LIMIT 10
`.trim();
const res3 = await fetch(
  "https://publications.europa.eu/webapi/rdf/sparql?query=" +
    encodeURIComponent(q3) +
    "&format=application/json",
  { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(60_000) },
);
const json3 = (await res3.json()) as {
  results?: { bindings?: Array<Record<string, { value?: string }>> };
};
console.log("\nCWP sample:");
for (const row of json3.results?.bindings ?? []) {
  console.log(row.date?.value, (row.titleEn?.value ?? "").slice(0, 100), row.celex?.value);
}
