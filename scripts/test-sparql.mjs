const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype ?ojRef WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2026-07-01"^^xsd:date)
  VALUES ?rtype { <http://publications.europa.eu/resource/authority/resource-type/SIGN_OJ_ATC> }
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL {
    ?exprEn cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
}
ORDER BY DESC(?date)
LIMIT 5
`;

const url = `https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`;
const res = await fetch(url);
const json = await res.json();
console.log(JSON.stringify(json.results?.bindings, null, 2));
