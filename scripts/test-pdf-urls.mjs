const urls = [
  "https://eur-lex.europa.eu/legal-content/NL/TXT/PDF/?uri=CELLAR:6bae0ead-8b36-11f1-910d-01aa75ed71a1",
  "https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELLAR:6bae0ead-8b36-11f1-910d-01aa75ed71a1",
  "https://eur-lex.europa.eu/legal-content/NL/TXT/PDF/?uri=COM:2026:413:FIN",
  "https://eur-lex.europa.eu/legal-content/NL/TXT/PDF/?uri=CELEX:52026PC0413",
];

for (const u of urls) {
  const r = await fetch(u, { redirect: "follow" });
  console.log(u.split("uri=")[1], "->", r.status, r.headers.get("content-type"), r.url.slice(0,120));
}

// titles for content work without lang filter - pick best
const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?title ?lang WHERE {
  ?contentWork owl:sameAs <http://publications.europa.eu/resource/oj/L_202690618> .
  ?expr cdm:expression_belongs_to_work ?contentWork ;
        cdm:expression_title ?title .
  BIND(lang(?title) AS ?lang)
  FILTER(?lang IN ("en", "nl", "de", "fr"))
} LIMIT 10`;
const json = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`)).json();
console.log("\ntitles:", JSON.stringify(json.results?.bindings, null, 2));
