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
  FILTER(
    CONTAINS(LCASE(?titleEn), "commission work programme") ||
    CONTAINS(LCASE(?titleEn), "commission work program") ||
    CONTAINS(LCASE(?titleEn), "work programme of the commission") ||
    CONTAINS(LCASE(?titleEn), "work programme 20")
  )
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

/**
 * Cellar authority codes for delegated acts.
 * NOTE: codes are `REG_DEL` / `DIR_DEL` / `DEC_DEL` — NOT `*DELEG*` (that substring
 * matches nothing and emptied the delegated_acts_register adapter).
 */
export const CELLAR_DELEGATED_RESOURCE_TYPES = [
  "REG_DEL",
  "DIR_DEL",
  "DEC_DEL",
  "REG_DEL_DRAFT",
  "DIR_DEL_DRAFT",
  "DEC_DEL_DRAFT",
] as const;

/**
 * Commission implementing acts used as a comitology proxy.
 * Explicit VALUES — never `CONTAINS("IMPL")` (that also matches MEAS_NATION_IMPL).
 */
export const CELLAR_COMITOLOGY_RESOURCE_TYPES = [
  "REG_IMPL",
  "DEC_IMPL",
  "DIR_IMPL",
  "REG_IMPL_DRAFT",
  "DEC_IMPL_DRAFT",
  "DIR_IMPL_DRAFT",
  "PROP_DEC_IMPL",
  "PROP_REG_IMPL",
] as const;

const RESOURCE_TYPE_BASE =
  "http://publications.europa.eu/resource/authority/resource-type";

function buildResourceTypeValues(codes: readonly string[]): string {
  const values = codes
    .map((code) => `<${RESOURCE_TYPE_BASE}/${code}>`)
    .join(" ");
  return `VALUES ?rtype { ${values} } ?work cdm:work_has_resource-type ?rtype .`;
}

/** Delegated acts via Cellar REG_DEL / DIR_DEL / DEC_DEL resource types. */
export function buildDelegatedActsQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 30;
  const celexFilter = options.requireCelex ? "FILTER(BOUND(?celex))" : "";
  // Accept NL-only titles too — EN expression is not always present on drafts.
  const titleFilter = options.requireTitle
    ? `FILTER((BOUND(?titleEn) && STRLEN(?titleEn) > 15) || (BOUND(?titleNl) && STRLEN(?titleNl) > 15) || BOUND(?celex))`
    : "";
  const typeFilter = buildResourceTypeValues(CELLAR_DELEGATED_RESOURCE_TYPES);

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ${typeFilter}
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

/** Implementing acts (comitology pipeline) via explicit Cellar IMPL resource types. */
export function buildComitologyQuery(options: CellarExtendedQueryOptions): string {
  const limit = options.limit ?? 30;
  const titleFilter = options.requireTitle
    ? `FILTER((BOUND(?titleEn) && STRLEN(?titleEn) > 15) || (BOUND(?titleNl) && STRLEN(?titleNl) > 15) || BOUND(?celex))`
    : "";
  const typeFilter = buildResourceTypeValues(CELLAR_COMITOLOGY_RESOURCE_TYPES);

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${options.dateFrom}"^^xsd:date)
  ${typeFilter}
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
    ? `FILTER((BOUND(?titleEn) && STRLEN(?titleEn) > 10) || (BOUND(?titleNl) && STRLEN(?titleNl) > 10) || BOUND(?celex))`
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
