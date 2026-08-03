const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?contentWork ?titleEn ?titleNl ?celex WHERE {
  ?contentWork owl:sameAs <http://publications.europa.eu/resource/oj/L_202690618> .
  OPTIONAL { ?contentWork cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?contentWork ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?contentWork ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
}`;
const json = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`)).json();
console.log(JSON.stringify(json.results?.bindings, null, 2));

// manifestation for COM
const q2 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?work ?manifestation ?type ?lang WHERE {
  BIND(<http://publications.europa.eu/resource/cellar/6bae0ead-8b36-11f1-910d-01aa75ed71a1> AS ?work)
  ?expr cdm:expression_belongs_to_work ?work .
  OPTIONAL { ?expr cdm:expression_uses_language ?lang . }
  ?manifestation cdm:manifestation_manifestation_source ?expr .
  OPTIONAL { ?manifestation cdm:manifestation_type ?type . }
  FILTER(CONTAINS(LCASE(STR(?type)), "pdf") || CONTAINS(LCASE(STR(?manifestation)), "pdf"))
} LIMIT 10`;
const j2 = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q2)}&format=application/json`)).json();
console.log("\nCOM pdf manif:", JSON.stringify(j2.results?.bindings, null, 2));

// try all manifestations for COM work
const q3 = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?manifestation ?type ?lang WHERE {
  BIND(<http://publications.europa.eu/resource/cellar/6bae0ead-8b36-11f1-910d-01aa75ed71a1> AS ?work)
  ?expr cdm:expression_belongs_to_work ?work .
  OPTIONAL { ?expr cdm:expression_uses_language ?lang . }
  ?manifestation cdm:manifestation_manifestation_source ?expr .
  OPTIONAL { ?manifestation cdm:manifestation_type ?type . }
} LIMIT 15`;
const j3 = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q3)}&format=application/json`)).json();
console.log("\nCOM all manif:", JSON.stringify(j3.results?.bindings?.slice(0,5), null, 2));

for (const row of j3.results?.bindings?.slice(0,3) ?? []) {
  const manif = row.manifestation.value;
  const pdf = `${manif}/DOC_1?format=pdf`;
  const r = await fetch(pdf, { method: "HEAD", redirect: "follow" });
  console.log("try", pdf.split("/").slice(-3).join("/"), r.status, r.headers.get("content-type"));
}
