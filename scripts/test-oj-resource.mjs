// Test EUR-Lex search API and OJ parent work
const tests = {
  eurlexSearch: `https://eur-lex.europa.eu/EURLexWebService?action=doQuery&language=EN&page=1&pageSize=3&query=DTS_SUBDOM=ALL_ALL&dateFrom=29/07/2026&dateTo=29/07/2026`,

  cellarParent: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?sig ?sameAs ?parent ?title ?lang ?celex ?ojRef ?pdf WHERE {
  ?sig cdm:work_date_document ?date .
  FILTER(?date >= "2026-07-29"^^<http://www.w3.org/2001/XMLSchema#date>)
  ?sig cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/SIGN_OJ_ATC> .
  OPTIONAL { ?sig owl:sameAs ?sameAs . }
  OPTIONAL {
    ?parent cdm:work_part_of_work ?sig .
    ?expr cdm:expression_belongs_to_work ?parent ;
          cdm:expression_title ?title .
    BIND(lang(?title) AS ?lang)
  }
  OPTIONAL { ?parent cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?parent cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL {
    ?manifestation cdm:manifestation_manifestation_source ?expr2 .
    ?expr2 cdm:expression_belongs_to_work ?parent .
    ?manifestation cdm:item_identifier ?pdf .
  }
} LIMIT 5`,

  ojIssue: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?title ?lang ?celex ?ojRef WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2026-07-29"^^<http://www.w3.org/2001/XMLSchema#date>)
  ?work cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/OJ> .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?title .
    BIND(lang(?title) AS ?lang)
  }
} LIMIT 5`,

  propReg: `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?date ?title ?lang ?celex WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2026-06-01"^^<http://www.w3.org/2001/XMLSchema#date>)
  ?work cdm:work_has_resource-type <http://publications.europa.eu/resource/authority/resource-type/PROP_REG> .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?title .
    BIND(lang(?title) AS ?lang)
  }
} ORDER BY DESC(?date) LIMIT 3`,
};

for (const [name, q] of Object.entries(tests)) {
  if (name === "eurlexSearch") continue;
  const url = `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`;
  const res = await fetch(url);
  const json = await res.json();
  console.log(`\n=== ${name} (${json.results?.bindings?.length ?? 0}) ===`);
  console.log(JSON.stringify(json.results?.bindings, null, 2));
}

// Try op download with GET
const dl = "https://op.europa.eu/o/opportal-service/download-handler?identifier=L_202690618&format=pdf&language=eng";
const r = await fetch(dl, { redirect: "follow" });
console.log("\nOP download:", r.status, r.headers.get("content-type"), r.url);

// Try cellar manifestation from RDF full object
const q2 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?m ?type WHERE {
  ?m cdm:manifestation_manifestation_source ?expr .
  ?expr cdm:expression_belongs_to_work <http://publications.europa.eu/resource/cellar/aa557b93-859b-11f1-bf5e-01aa75ed71a1> .
  OPTIONAL { ?m cdm:manifestation_type ?type . }
} LIMIT 10`;
const url2 = `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q2)}&format=application/json`;
const j2 = await (await fetch(url2)).json();
console.log("\n=== sig manifestations ===", JSON.stringify(j2.results?.bindings, null, 2));

// Query manifestations linked via signature
const q3 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?sig ?manifestation ?item WHERE {
  ?sig cdm:signature_digital_signs_manifestation ?manifestation .
  ?sig cdm:work_date_document ?date .
  FILTER(?date >= "2026-07-29"^^<http://www.w3.org/2001/XMLSchema#date>)
  OPTIONAL { ?manifestation cdm:item_identifier ?item . }
} LIMIT 10`;
const j3 = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q3)}&format=application/json`)).json();
console.log("\n=== signed manifestations ===", JSON.stringify(j3.results?.bindings, null, 2));
