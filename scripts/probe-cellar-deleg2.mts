const queries = [
  {
    name: "rtype contains del (not impl)",
    q: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT DISTINCT ?rtype (COUNT(?work) AS ?n) WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2020-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(CONTAINS(LCASE(STR(?rtype)), "del"))
  FILTER(!CONTAINS(LCASE(STR(?rtype)), "impl"))
  FILTER(!CONTAINS(LCASE(STR(?rtype)), "model"))
  FILTER(!CONTAINS(LCASE(STR(?rtype)), "deliver"))
}
GROUP BY ?rtype
ORDER BY DESC(?n)
LIMIT 40
`.trim(),
  },
  {
    name: "title delegated regulation sample",
    q: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2025-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  ?expr cdm:expression_belongs_to_work ?work ;
        cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(CONTAINS(LCASE(?titleEn), "delegated regulation") || CONTAINS(LCASE(?titleEn), "delegated directive") || CONTAINS(LCASE(?titleEn), "delegated decision"))
}
ORDER BY DESC(?date)
LIMIT 15
`.trim(),
  },
  {
    name: "CWP broader title",
    q: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2020-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  ?expr cdm:expression_belongs_to_work ?work ;
        cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(CONTAINS(LCASE(?titleEn), "commission work programme") || CONTAINS(LCASE(?titleEn), "work programme 202"))
}
ORDER BY DESC(?date)
LIMIT 15
`.trim(),
  },
];

for (const item of queries) {
  console.log(`\n=== ${item.name} ===`);
  const res = await fetch(
    "https://publications.europa.eu/webapi/rdf/sparql?query=" +
      encodeURIComponent(item.q) +
      "&format=application/json",
    { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(90_000) },
  );
  console.log("HTTP", res.status);
  const json = (await res.json()) as {
    results?: { bindings?: Array<Record<string, { value?: string }>> };
  };
  const rows = json.results?.bindings ?? [];
  console.log("rows", rows.length);
  for (const row of rows.slice(0, 15)) {
    if (row.n) {
      console.log(`${row.n.value}\t${row.rtype?.value}`);
    } else {
      console.log(
        row.date?.value,
        row.rtype?.value?.split("/").pop(),
        row.celex?.value,
        (row.titleEn?.value ?? "").slice(0, 90),
      );
    }
  }
}
