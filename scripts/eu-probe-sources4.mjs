async function probe5() {
  const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?agent WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2025-01-01"^^xsd:date)
  ?work cdm:work_created_by_agent ?agent .
  FILTER(CONTAINS(LCASE(STR(?agent)), "consilium") || CONTAINS(LCASE(STR(?agent)), "council"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
} ORDER BY DESC(?date) LIMIT 5`;
  try {
    const r = await fetch(
      `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`,
      { signal: AbortSignal.timeout(30000) },
    );
    const j = await r.json();
    console.log("Council Cellar:", JSON.stringify(j.results?.bindings ?? []).slice(0, 1000));
  } catch (e) {
    console.log("Council Cellar err", e.message);
  }

  // EP external with creator filter - inspect one doc fully
  try {
    const r = await fetch(
      "https://data.europarl.europa.eu/api/v2/external-documents?limit=1&year=2025&offset=100",
      { headers: { Accept: "application/ld+json" }, signal: AbortSignal.timeout(20000) },
    );
    const j = await r.json();
    console.log("external full:", JSON.stringify(j.data?.[0], null, 2).slice(0, 2000));
  } catch (e) {
    console.log("external err", e.message);
  }
}

probe5();
