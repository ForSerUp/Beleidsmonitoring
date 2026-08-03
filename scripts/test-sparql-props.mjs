const q = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?work ?date ?titleNl ?titleEn ?titleAny ?celex ?ojRef ?sameAs ?manifestation ?pdfItem WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "2026-07-01"^^xsd:date)
  VALUES ?rtype {
    <http://publications.europa.eu/resource/authority/resource-type/SIGN_OJ_ATC>
    <http://publications.europa.eu/resource/authority/resource-type/PROP_REG>
  }
  ?work cdm:work_has_resource-type ?rtype .
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL { ?work owl:sameAs ?sameAs . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  OPTIONAL {
    ?exprEn cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprAny cdm:expression_belongs_to_work ?work ;
             cdm:expression_title ?titleAny .
    FILTER(!isBlank(?titleAny))
  }
  OPTIONAL {
    ?work cdm:signature_digital_signs_manifestation ?manifestation .
    OPTIONAL { ?manifestation cdm:item_identifier ?pdfItem . }
  }
}
ORDER BY DESC(?date)
LIMIT 8
`;
const json = await (await fetch(`https://publications.europa.eu/webapi/rdf/sparql?query=${encodeURIComponent(q)}&format=application/json`)).json();
for (const row of json.results?.bindings ?? []) {
  const pick = (k) => row[k]?.value;
  console.log({
    date: pick("date"),
    celex: pick("celex"),
    ojRef: pick("ojRef"),
    sameAs: pick("sameAs")?.split("/").pop(),
    titleNl: pick("titleNl")?.slice(0,80),
    titleEn: pick("titleEn")?.slice(0,80),
    titleAny: pick("titleAny")?.slice(0,80),
    pdfItem: pick("pdfItem"),
    manifestation: pick("manifestation")?.split("/").pop(),
  });
}

// Test manifestation download
const manif = "http://publications.europa.eu/resource/cellar/cbf8e0d7-871e-11f1-bf5e-01aa75ed71a1.0002.01";
const r = await fetch(manif, { redirect: "follow", headers: { Accept: "application/pdf,*/*" } });
console.log("\nmanifestation fetch:", r.status, r.headers.get("content-type"), r.url);
