import type { Document, EuDocumentType, EuropeanSource } from "@/lib/types";
import {
  executeCellarSparql,
  normalizeCellarRow,
  parseCellarSparqlRows,
  type CellarSparqlRow,
} from "@/lib/sources/eu/cellar-sparql";

export interface CellarExtendedQueryOptions {
  dateFrom: string;
  limit?: number;
  offset?: number;
  requireTitle?: boolean;
  requireCelex?: boolean;
}

function offsetClause(offset: number | undefined): string {
  return offset && offset > 0 ? `OFFSET ${offset}` : "";
}

/** Commission Work Programme entries via title match on COM/ANN works. */
export function buildCwpQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 25;
  const titleFilter = options.requireTitle
    ? `FILTER(BOUND(?titleEn) && STRLEN(?titleEn) > 10)`
    : "";

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(?rtype = <http://publications.europa.eu/resource/authority/resource-type/COM>
      || ?rtype = <http://publications.europa.eu/resource/authority/resource-type/ANN>)
  ?expr cdm:expression_belongs_to_work ?work ;
        cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(CONTAINS(LCASE(?titleEn), "work programme") || CONTAINS(LCASE(?titleEn), "work program"))
  ${titleFilter}
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
}
ORDER BY DESC(?date)
LIMIT ${limit}
${offsetClause(options.offset)}
`.trim();
}

/** Delegated acts via Cellar resource-type URI match. */
export function buildDelegatedActsQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 30;
  const celexFilter = options.requireCelex ? "FILTER(BOUND(?celex))" : "";
  const titleFilter = options.requireTitle
    ? `FILTER(BOUND(?titleEn) && STRLEN(?titleEn) > 15)`
    : "";

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(CONTAINS(STR(?rtype), "DELEG"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  ${celexFilter}
  ${titleFilter}
}
ORDER BY DESC(?date)
LIMIT ${limit}
${offsetClause(options.offset)}
`.trim();
}

/** Implementing acts (comitology pipeline) via Cellar resource-type URI match. */
export function buildComitologyQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 30;
  const titleFilter = options.requireTitle
    ? `FILTER(BOUND(?titleEn) && STRLEN(?titleEn) > 15)`
    : "";

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(CONTAINS(STR(?rtype), "IMPL"))
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  ${titleFilter}
}
ORDER BY DESC(?date)
LIMIT ${limit}
${offsetClause(options.offset)}
`.trim();
}

/** Council preparatory documents (NOTE type) as proxy for Public Register metadata. */
export function buildCouncilNoteQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 30;
  const titleFilter = options.requireTitle
    ? `FILTER(BOUND(?titleEn) && STRLEN(?titleEn) > 10)`
    : "";

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ?work cdm:work_has_resource-type ?rtype .
  FILTER(?rtype = <http://publications.europa.eu/resource/authority/resource-type/NOTE>
      || ?rtype = <http://publications.europa.eu/resource/authority/resource-type/NOTE_INFO>)
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL {
    ?expr cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  ${titleFilter}
}
ORDER BY DESC(?date)
LIMIT ${limit}
${offsetClause(options.offset)}
`.trim();
}

export async function fetchCellarExtendedDocuments(options: {
  source: EuropeanSource;
  queryBuilder: (opts: CellarExtendedQueryOptions) => string;
  dateFrom: string;
  limit?: number;
  offset?: number;
  documentTypeOverride?: EuDocumentType;
  organisation?: Document["organisation"];
}): Promise<Document[]> {
  const query = options.queryBuilder({
    dateFrom: options.dateFrom,
    limit: options.limit ?? 30,
    offset: options.offset,
    requireTitle: true,
  });

  const response = await executeCellarSparql(query);
  const rows = parseCellarSparqlRows(response);

  return rows
    .filter((row) => row.work && (row.title || row.celex))
    .map((row) => {
      const cellarSource =
        options.source === "official_journal" ? "cellar" : options.source;
      const doc = normalizeCellarRow(
        row as CellarSparqlRow,
        cellarSource as "eur_lex" | "cellar" | "official_journal",
      );
      return {
        ...doc,
        id: `${options.source}-${doc.externalId}`,
        source: options.source,
        documentType: options.documentTypeOverride ?? doc.documentType,
        organisation: options.organisation ?? doc.organisation,
        metadata: {
          ...doc.metadata,
          liveSource: true,
          accessMethod: "cellar_sparql",
        },
      };
    });
}
