async function probe4() {
  // Recent EP procedures - try filter params
  for (const qs of [
    "limit=5&offset=22000",
    "limit=5&offset=22080",
    "limit=5&sort=lastModified,desc",
    "limit=5&year=2025",
  ]) {
    try {
      const r = await fetch(`https://data.europarl.europa.eu/api/v2/procedures?${qs}`, {
        headers: { Accept: "application/ld+json" },
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json();
      console.log("procedures", qs, ":", j.data?.map((d) => d.label).join(", "));
    } catch (e) {
      console.log("procedures", qs, e.message);
    }
  }

  // procedure events
  try {
    const r = await fetch(
      "https://data.europarl.europa.eu/api/v2/procedure-events?limit=3&year=2025",
      { headers: { Accept: "application/ld+json" }, signal: AbortSignal.timeout(20000) },
    );
    console.log("procedure-events", r.status);
    const j = await r.json();
    console.log(JSON.stringify(j.data?.slice(0, 2), null, 2).slice(0, 1000));
  } catch (e) {
    console.log("procedure-events err", e.message);
  }

  // Cellar council docs - ST documents via resource type
  for (const type of ["ST_DOC", "NOTE", "NOTE_AGENDA", "NOTE_INFO"]) {
    const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT (COUNT(?work) AS ?c) WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2025-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/${type}> .
}`;
    try {
      const r = await fetch(
        `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`,
        { signal: AbortSignal.timeout(20000) },
      );
      const j = await r.json();
      console.log("Cellar", type, j.results?.bindings?.[0]?.c?.value ?? 0);
    } catch (e) {
      console.log(type, e.message);
    }
  }

  // HYS CLOSED status
  try {
    const r = await fetch(
      "https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives?language=EN&page=0&size=3&initiativeStatuses=CLOSED",
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) },
    );
    console.log("HYS CLOSED", r.status);
    const j = await r.json();
    const items = j.initiativeResultDtoPage?.content ?? [];
    console.log("count", items.length, items[0]?.shortTitle);
  } catch (e) {
    console.log("HYS CLOSED err", e.message);
  }
}

probe4();
