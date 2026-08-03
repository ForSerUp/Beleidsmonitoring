const cellarId = "0a4dda56-859d-11f1-bf5e-01aa75ed71a1";
const rdf = await (await fetch(`https://publications.europa.eu/resource/cellar/${cellarId}/rdf/object/full`, { headers: { Accept: "application/rdf+xml" } })).text();

// Extract titles and PDF links from RDF
const titles = [...rdf.matchAll(/expression_title[^>]*>([^<]+)</g)].slice(0,5);
const langs = [...rdf.matchAll(/expression_uses_language[^>]*resource="([^"]+)"/g)].slice(0,5);
const streams = [...rdf.matchAll(/manifestation_has_item[^>]*resource="([^"]+)"/g)];
console.log("titles sample:", titles.map(m=>m[1].slice(0,80)));
console.log("langs:", langs.map(m=>m[1].split("/").pop()));
console.log("streams:", streams.map(m=>m[1]));

for (const stream of streams.slice(0,3).map(m=>m[1])) {
  for (const accept of ["application/pdf", "application/octet-stream", "*/*"]) {
    const r = await fetch(stream, { headers: { Accept: accept }, redirect: "follow" });
    console.log(stream.split("/").slice(-2).join("/"), accept, "->", r.status, r.headers.get("content-type"));
  }
}

// Try publications download API
const dl = `https://publications.europa.eu/resource/cellar/${cellarId}.0002.01/DOC_1?format=pdf`;
const r2 = await fetch(dl, { redirect: "follow" });
console.log("\ndl:", r2.status, r2.headers.get("content-type"), r2.url);

// SPARQL on the actual OJ work (not sig)
const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?title ?lang ?celex ?ojRef ?series WHERE {
  BIND(<http://publications.europa.eu/resource/cellar/${cellarId}> AS ?work)
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL { ?work cdm:resource_legal_oj_series ?series . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?title .
    BIND(lang(?title) AS ?lang)
  }
} LIMIT 30`;
const json = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`)).json();
console.log("\nSPARQL OJ work:", JSON.stringify(json.results?.bindings?.filter(b=>b.title).slice(0,5), null, 2));
