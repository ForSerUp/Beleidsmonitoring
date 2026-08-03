async function probe() {
  // EP Open Data
  try {
    const d = new Date();
    d.setDate(d.getDate() - 90);
    const df = d.toISOString().slice(0, 10);
    const url = `https://data.europarl.europa.eu/api/v2/documents?limit=2&offset=0&dateFrom=${df}`;
    const r = await fetch(url, {
      headers: { Accept: "application/ld+json" },
      signal: AbortSignal.timeout(20000),
    });
    console.log("EP Open Data:", r.status);
    const j = await r.json();
    console.log("EP keys:", Object.keys(j).slice(0, 8));
    const items = j["@graph"] ?? j.data ?? [];
    console.log("EP items:", Array.isArray(items) ? items.length : typeof items);
    if (Array.isArray(items) && items[0]) {
      console.log("EP sample:", JSON.stringify(items[0]).slice(0, 400));
    }
  } catch (e) {
    console.log("EP err:", e.message);
  }

  // EP procedures endpoint
  try {
    const url =
      "https://data.europarl.europa.eu/api/v2/procedures?limit=2&offset=0";
    const r = await fetch(url, {
      headers: { Accept: "application/ld+json" },
      signal: AbortSignal.timeout(20000),
    });
    console.log("EP procedures:", r.status);
    const j = await r.json();
    const items = j["@graph"] ?? [];
    console.log("EP proc count:", items.length, items[0] ? JSON.stringify(items[0]).slice(0, 400) : "");
  } catch (e) {
    console.log("EP proc err:", e.message);
  }

  // Council SPARQL
  try {
    const q = `
PREFIX cdm: <http://data.consilium.europa.eu/ontology/cdm#>
SELECT ?doc ?title ?date WHERE {
  ?doc a cdm:CouncilDocument .
  ?doc cdm:title ?title .
  ?doc cdm:dateDocument ?date .
} ORDER BY DESC(?date) LIMIT 2`;
    const url = `https://data.consilium.europa.eu/sparql?query=${encodeURIComponent(q)}&format=application/json`;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    console.log("Council SPARQL:", r.status);
    const j = await r.json();
    console.log("Council sample:", JSON.stringify(j.results?.bindings?.[0] ?? j).slice(0, 500));
  } catch (e) {
    console.log("Council err:", e.message);
  }

  // Regdel
  for (const path of [
    "/regdel/api/delegatedActs?page=0&size=2",
    "/regdel/rest/delegatedActs?size=2",
    "/regdel/api/public/delegatedActs?size=2",
  ]) {
    try {
      const r = await fetch(`https://webgate.ec.europa.eu${path}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      const t = await r.text();
      console.log("Regdel", path, ":", r.status, t.slice(0, 200));
    } catch (e) {
      console.log("Regdel", path, "err:", e.message);
    }
  }

  // Comitology
  for (const path of [
    "/api/committees?size=2",
    "/api/meetings?size=2",
    "/comitology-register/api/committees?size=2",
  ]) {
    try {
      const r = await fetch(`https://comitology-register.ec.europa.eu${path}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      const t = await r.text();
      console.log("Comitology", path, ":", r.status, t.slice(0, 200));
    } catch (e) {
      console.log("Comitology", path, "err:", e.message);
    }
  }

  // EP Observatory RSS
  try {
    const r = await fetch(
      "https://oeil.secure.europarl.europa.eu/oeil/rss/en/procedure/2021/0106(COD)",
      { signal: AbortSignal.timeout(15000) },
    );
    console.log("EP OEIL RSS proc:", r.status, (await r.text()).slice(0, 300));
  } catch (e) {
    console.log("EP OEIL RSS err:", e.message);
  }

  // CWP + DELEG Cellar
  for (const [label, type] of [
    ["CWP", "CWP"],
    ["DELEG_ACT", "DELEG_ACT"],
    ["IMPL_ACT", "IMPL_ACT"],
  ]) {
    try {
      const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?celex WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2024-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/${type}> .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
} ORDER BY DESC(?date) LIMIT 3`;
      const url = `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`;
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      console.log(label, "Cellar:", r.status);
      const j = await r.json();
      console.log(label, "sample:", JSON.stringify(j.results?.bindings ?? []).slice(0, 500));
    } catch (e) {
      console.log(label, "err:", e.message);
    }
  }
}

async function probe2() {
  for (const base of [
    "http://data.consilium.europa.eu/sparql",
    "https://data.consilium.europa.eu/sparql",
  ]) {
    try {
      const q = "SELECT * WHERE { ?s ?p ?o } LIMIT 1";
      const r = await fetch(
        `${base}?query=${encodeURIComponent(q)}&format=application/json`,
        { signal: AbortSignal.timeout(15000) },
      );
      console.log(base, r.status, (await r.text()).slice(0, 200));
    } catch (e) {
      console.log(base, e.message);
    }
  }

  for (const epPath of [
    "plenary-documents?limit=2&year=2025",
    "external-documents?limit=2&year=2025",
    "committee-documents?limit=2&year=2025",
    "adopted-texts?limit=2&year=2025",
    "procedures?limit=2&offset=0",
  ]) {
    try {
      const r = await fetch(`https://data.europarl.europa.eu/api/v2/${epPath}`, {
        headers: { Accept: "application/ld+json" },
        signal: AbortSignal.timeout(30000),
      });
      console.log("EP", epPath.split("?")[0], r.status);
      const j = await r.json();
      const g = j["@graph"] ?? [];
      console.log("  count:", g.length, g[0] ? JSON.stringify(g[0]).slice(0, 350) : JSON.stringify(j).slice(0, 200));
    } catch (e) {
      console.log("EP", epPath, e.message);
    }
  }

  for (const type of [
    "WORK_PROG",
    "CWP",
    "ANN",
    "ANN_CWP",
    "PLAN_WORK",
    "DELEG_ACT",
    "DEL_ACT",
    "ACT_DELEG",
    "IMPL_ACT",
    "IMP_ACT",
  ]) {
    const q = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT (COUNT(?work) AS ?c) WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2020-01-01"^^xsd:date)
  ?work cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/${type}> .
}`;
    try {
      const r = await fetch(
        `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`,
        { signal: AbortSignal.timeout(20000) },
      );
      const j = await r.json();
      console.log("Cellar type", type, ":", j.results?.bindings?.[0]?.c?.value ?? 0);
    } catch (e) {
      console.log("Cellar type", type, "err:", e.message);
    }
  }

  // OEIL search API
  try {
    const r = await fetch(
      "https://oeil.secure.europarl.europa.eu/oeil/api/procedure/search?language=en&page=0&size=2&sort=DATE,DESC",
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) },
    );
    console.log("OEIL search API:", r.status, (await r.text()).slice(0, 400));
  } catch (e) {
    console.log("OEIL search API err:", e.message);
  }
}

probe().then(() => probe2());
