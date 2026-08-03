async function probe3() {
  // EP external docs - council source
  try {
    const r = await fetch(
      "https://data.europarl.europa.eu/api/v2/external-documents?limit=5&year=2025",
      { headers: { Accept: "application/ld+json" }, signal: AbortSignal.timeout(30000) },
    );
    const j = await r.json();
    console.log("external docs sample:", JSON.stringify(j.data?.slice(0, 2), null, 2).slice(0, 1200));
  } catch (e) {
    console.log("external err", e.message);
  }

  // EP procedures - recent COD
  try {
    const r = await fetch(
      "https://data.europarl.europa.eu/api/v2/procedures?limit=5&offset=0",
      { headers: { Accept: "application/ld+json" }, signal: AbortSignal.timeout(30000) },
    );
    const j = await r.json();
    console.log("procedures sample:", JSON.stringify(j.data?.slice(0, 2), null, 2).slice(0, 1200));
  } catch (e) {
    console.log("proc err", e.message);
  }

  // Cellar delegated acts - search by title
  const q1 = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2024-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(CONTAINS(STR(?rtype), "DELEG") || CONTAINS(STR(?rtype), "IMPL"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
} ORDER BY DESC(?date) LIMIT 5`;
  try {
    const r = await fetch(
      `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q1)}&format=application/json`,
      { signal: AbortSignal.timeout(30000) },
    );
    const j = await r.json();
    console.log("Cellar DELEG/IMPL:", JSON.stringify(j.results?.bindings ?? []).slice(0, 800));
  } catch (e) {
    console.log("Cellar DELEG err", e.message);
  }

  // CWP - title search
  const q2 = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2023-01-01"^^xsd:date)
  ?expr cdm:expression_belongs_to_work ?work ;
        cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(CONTAINS(LCASE(?titleEn), "work programme") || CONTAINS(LCASE(?titleEn), "work program"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:work_has_resource-type ?rtype . }
} ORDER BY DESC(?date) LIMIT 5`;
  try {
    const r = await fetch(
      `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q2)}&format=application/json`,
      { signal: AbortSignal.timeout(30000) },
    );
    const j = await r.json();
    console.log("CWP title search:", JSON.stringify(j.results?.bindings ?? []).slice(0, 800));
  } catch (e) {
    console.log("CWP err", e.message);
  }

  // Council register - try consilium search
  for (const url of [
    "https://www.consilium.europa.eu/register/en?q=&limit=2",
    "https://www.consilium.europa.eu/register/api/documents?limit=2",
    "https://www.consilium.europa.eu/register/en/documents?limit=2",
  ]) {
    try {
      const r = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      console.log("Council", url.split(".eu")[1], r.status, (await r.text()).slice(0, 200));
    } catch (e) {
      console.log("Council", url, e.message);
    }
  }

  // Comitology transparency register
  try {
    const r = await fetch(
      "https://ec.europa.eu/transparency/comitology/v1/committees?language=en&page=0&size=2",
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) },
    );
    console.log("Comitology transparency:", r.status, (await r.text()).slice(0, 400));
  } catch (e) {
    console.log("Comitology transparency err", e.message);
  }

  // Regdel HTML page for network
  try {
    const r = await fetch("https://webgate.ec.europa.eu/regdel/#/delegatedActs?lang=en", {
      signal: AbortSignal.timeout(15000),
    });
    console.log("Regdel HTML:", r.status, (await r.text()).slice(0, 200));
  } catch (e) {
    console.log("Regdel HTML err", e.message);
  }
}

probe3();
