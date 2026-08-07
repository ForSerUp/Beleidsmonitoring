import type {
  Document,
  EuDocumentType,
  EuStatus,
  EuropeanSource,
  LegislativeStage,
} from "@/lib/types";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { extractProcedureIdFromText } from "@/lib/sources/eu/ep-open-data-client";
import { toIsoDate } from "@/lib/sources/normalize";

export const CELLAR_SPARQL_ENDPOINT =
  "https://publications.europa.eu/webapi/rdf/sparql";

/** Bump when EU Cellar normalization/enrichment changes — clears stale localStorage. */
export const EU_CELLAR_ADAPTER_VERSION = 5;

const RESOURCE_TYPE_BASE =
  "http://publications.europa.eu/resource/authority/resource-type";

const OJ_RESOURCE_BASE = "http://publications.europa.eu/resource/oj/";

/** Resource types fetched per EU source adapter. */
export const CELLAR_RESOURCE_TYPES: Record<
  Extract<EuropeanSource, "eur_lex" | "cellar" | "official_journal">,
  string[]
> = {
  eur_lex: ["PROP_DEC", "PROP_REG", "PROP_DIR", "COM", "SWD", "JOIN"],
  cellar: [
    "PROP_DEC",
    "PROP_REG",
    "PROP_DIR",
    "COM",
    "SWD",
    "DIR",
    "REG",
    "DEC",
    "CONS_TEXT",
  ],
  official_journal: ["SIGN_OJ_ATC", "OJ", "OJ_L", "OJ_C"],
};

export interface CellarSparqlRow {
  work: string;
  date: string;
  title?: string;
  titleNl?: string;
  celex?: string;
  resourceType?: string;
  sameAs?: string;
  ojRef?: string;
  manifestation?: string;
  /** Resolved from linked OJ content work (SIGN_OJ_ATC). */
  contentTitleNl?: string;
  contentTitleEn?: string;
  contentCelex?: string;
  contentOjRef?: string;
}

interface SparqlBinding {
  type?: string;
  value?: string;
  datatype?: string;
  "xml:lang"?: string;
}

interface SparqlResponse {
  results?: {
    bindings?: Array<Record<string, SparqlBinding>>;
  };
}

function defaultDateFrom(): string {
  return resolveEuSyncDateFrom();
}

function cellarUuidFromWorkUri(workUri: string): string | null {
  const match = workUri.match(/\/resource\/cellar\/([0-9a-f-]+)$/i);
  return match?.[1] ?? null;
}

function resourceTypeCode(typeUri: string | undefined): string | null {
  if (!typeUri) return null;
  const parts = typeUri.split("/");
  return parts[parts.length - 1] ?? null;
}

/** Internal Publications Office identifiers like `L_202690629_SIG` / `L_202690673SIG`. */
export function isInternalSigTitle(value: string | undefined | null): boolean {
  if (!value?.trim()) return false;
  return /^[LC]_\d+(_\d+)?(_)?SIG$/i.test(value.trim());
}

function cleanTitle(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed || isInternalSigTitle(trimmed)) return null;
  return trimmed;
}

export interface OjHumanRef {
  series: "L" | "C";
  identifier: string;
  label: string;
}

/** Parse `L_202690618_SIG` / sameAs URI into a readable OJ reference. */
export function parseOjHumanRef(
  sameAs: string | undefined | null,
): OjHumanRef | null {
  if (!sameAs) return null;
  const tail = sameAs.split("/").pop() ?? "";
  const match = tail.match(/^([LC])_(\d{4})(\d+)(?:_SIG)?$/i);
  if (!match) return null;
  const series = match[1].toUpperCase() as "L" | "C";
  const year = match[2];
  const number = match[3].replace(/^0+/, "") || match[3];
  const identifier = `${series}_${match[2]}${match[3]}`;
  return {
    series,
    identifier,
    label: `${series} ${year}/${number}`,
  };
}

function ojBaseUriFromSameAs(sameAs: string): string | null {
  if (!sameAs.includes(OJ_RESOURCE_BASE)) return null;
  return sameAs.replace(/_SIG$/i, "");
}

function buildOjFallbackTitle(ojRef: OjHumanRef, isoDate: string): string {
  const formattedDate = isoDate
    ? new Date(isoDate).toLocaleDateString("nl-NL", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";
  const seriesLabel = ojRef.series === "L" ? "L-reeks" : "C-reeks";
  return formattedDate
    ? `Publicatieblad van de Europese Unie (${seriesLabel}) — ${formattedDate} (${ojRef.label})`
    : `Publicatieblad van de Europese Unie (${seriesLabel}, ${ojRef.label})`;
}

function mapResourceTypeToEuDocumentType(code: string | null): EuDocumentType {
  switch (code) {
    case "PROP_DEC":
    case "PROP_REG":
    case "PROP_DIR":
      return "commission_proposal";
    case "COM":
    case "JOIN":
      return "com_document";
    case "SWD":
      return "staff_working_document";
    case "SIGN_OJ_ATC":
    case "OJ":
    case "OJ_L":
    case "OJ_C":
      return "official_journal_publication";
    case "DIR":
    case "REG":
    case "DEC":
      return "consolidated_text";
    case "CONS_TEXT":
      return "consolidated_text";
    case "NOTE":
    case "NOTE_INFO":
      return "council_document";
    default: {
      const upper = code?.toUpperCase() ?? "";
      // Cellar codes are REG_DEL / DIR_DEL (not *DELEG*) and REG_IMPL / DEC_IMPL.
      if (upper.includes("DELEG") || /(^|_)DEL(_|$)/.test(upper)) {
        return "delegated_act";
      }
      if (/(^|_)IMPL(_|$)/.test(upper) || upper.includes("IMPL")) {
        return "implementing_act";
      }
      if (upper.includes("NOTE")) return "council_document";
      return "com_document";
    }
  }
}

function mapToLegislativeStage(docType: EuDocumentType): LegislativeStage {
  switch (docType) {
    case "commission_proposal":
    case "com_document":
      return "commission_proposal";
    case "official_journal_publication":
    case "consolidated_text":
      return "publication";
    case "council_document":
    case "presidency_compromise":
    case "general_approach":
      return "council";
    case "delegated_act":
    case "implementing_act":
      return "delegated_acts";
    default:
      return "preparatory";
  }
}

function parseComFromSameAs(sameAs: string | undefined | null): string | null {
  if (!sameAs) return null;
  const tail = decodeURIComponent(sameAs.split("/").pop() ?? "");
  const finMatch = tail.match(/^COM_(\d{4})_(\d+)_FIN$/i);
  if (finMatch) {
    return `COM(${finMatch[1]}) ${Number(finMatch[2])} final`;
  }
  const pctMatch = tail.match(/^COM%28(\d{4})%29(\d+)%20final$/i);
  if (pctMatch) {
    return `COM(${pctMatch[1]}) ${Number(pctMatch[2])} final`;
  }
  return null;
}

/** EUR-Lex HTML view (browser-friendly; mirrors NL `.html` source pages). */
export function buildEurLexHtmlUrl(options: {
  celex: string | null;
  cellarUuid: string | null;
  sameAs: string | null;
  ojRef: OjHumanRef | null;
  preferLanguage?: "NL" | "EN";
}): string {
  const lang = options.preferLanguage ?? "NL";
  if (options.celex) {
    return `https://eur-lex.europa.eu/legal-content/${lang}/TXT/HTML/?uri=CELEX:${encodeURIComponent(options.celex)}`;
  }
  if (options.cellarUuid) {
    return `https://eur-lex.europa.eu/legal-content/${lang}/TXT/HTML/?uri=CELLAR:${options.cellarUuid}`;
  }
  if (options.ojRef) {
    return `https://eur-lex.europa.eu/legal-content/${lang}/TXT/HTML/?uri=OJ:${options.ojRef.label.replace(" ", ":")}`;
  }
  if (options.sameAs?.includes(OJ_RESOURCE_BASE)) {
    const base = options.sameAs.replace(/_SIG$/i, "");
    return `https://eur-lex.europa.eu/legal-content/${lang}/TXT/HTML/?uri=${encodeURIComponent(base.split("/").pop() ?? base)}`;
  }
  return "https://eur-lex.europa.eu/";
}

function buildSourceUrl(options: {
  celex: string | null;
  cellarUuid: string | null;
  sameAs: string | null;
  ojRef: OjHumanRef | null;
  preferLanguage?: "NL" | "EN";
}): string {
  return buildEurLexHtmlUrl(options);
}

function buildComNumber(celex: string | null): string | null {
  if (!celex) return null;
  const match = celex.match(/^5(\d{4})PC(\d+)/i);
  if (!match) return null;
  return `COM(${match[1]}) ${Number(match[2])} final`;
}

export function buildCellarPdfUrl(manifestation: string | null | undefined): string | null {
  if (!manifestation?.trim()) return null;
  const base = manifestation.replace(/\/$/, "").replace(/^http:/i, "https:");
  return `${base}/DOC_1?format=pdf`;
}

const DEFAULT_CELLAR_TIMEOUT_MS = 45_000;

export async function executeCellarSparql(
  query: string,
  options?: { timeoutMs?: number },
): Promise<SparqlResponse> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_CELLAR_TIMEOUT_MS;
  const url = `${CELLAR_SPARQL_ENDPOINT}?query=${encodeURIComponent(query)}&format=application/json`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Cellar SPARQL HTTP ${response.status}`);
  }
  return (await response.json()) as SparqlResponse;
}

function buildResourceTypeFilter(codes: string[]): string {
  const values = codes
    .map((code) => `<${RESOURCE_TYPE_BASE}/${code}>`)
    .join(" ");
  return `VALUES ?rtype { ${values} } ?work cdm:work_has_resource-type ?rtype .`;
}

export function buildCellarWorksQuery(options: {
  resourceTypes: string[];
  dateFrom?: string;
  limit?: number;
  offset?: number;
  requireTitleOrCelex?: boolean;
}): string {
  const dateFrom = options.dateFrom ?? defaultDateFrom();
  const limit = options.limit ?? 50;
  const offset = options.offset && options.offset > 0 ? `\nOFFSET ${options.offset}` : "";
  const typeFilter = buildResourceTypeFilter(options.resourceTypes);
  const qualityFilter = options.requireTitleOrCelex
    ? "FILTER(BOUND(?celex) || (BOUND(?titleEn) && STRLEN(?titleEn) > 12) || (BOUND(?titleNl) && STRLEN(?titleNl) > 12))"
    : "";

  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype ?sameAs ?ojRef ?manifestation WHERE {
  ?work cdm:work_date_document ?date .
  FILTER(?date >= "${dateFrom}"^^xsd:date)
  ${typeFilter}
  BIND(?rtype AS ?resourceType)
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL { ?work owl:sameAs ?sameAs . }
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
  OPTIONAL {
    ?work cdm:signature_digital_signs_manifestation ?manifestation .
  }
  ${qualityFilter}
}
ORDER BY DESC(?date)
LIMIT ${limit}${offset}
`.trim();
}

function aggregateCellarRows(bindings: Array<Record<string, SparqlBinding>>): CellarSparqlRow[] {
  const byWork = new Map<string, CellarSparqlRow>();

  for (const row of bindings) {
    const work = row.work?.value ?? "";
    if (!work) continue;

    let entry = byWork.get(work);
    if (!entry) {
      entry = {
        work,
        date: row.date?.value ?? "",
        title: row.titleEn?.value,
        titleNl: row.titleNl?.value,
        celex: row.celex?.value,
        resourceType: row.rtype?.value ?? row.resourceType?.value,
        sameAs: row.sameAs?.value,
        ojRef: row.ojRef?.value,
      };
      byWork.set(work, entry);
    }

    const titleNl = cleanTitle(row.titleNl?.value);
    const titleEn = cleanTitle(row.titleEn?.value);
    if (titleNl && !entry.titleNl) entry.titleNl = titleNl;
    if (titleEn && !entry.title) entry.title = titleEn;
    if (row.celex?.value && !entry.celex) entry.celex = row.celex.value;
    if (row.ojRef?.value && !entry.ojRef) entry.ojRef = row.ojRef.value;
    if (row.sameAs?.value && !entry.sameAs) entry.sameAs = row.sameAs.value;

    const manifestation = row.manifestation?.value;
    if (manifestation && !entry.manifestation) {
      entry.manifestation = manifestation;
    }
  }

  return [...byWork.values()];
}

export function parseCellarSparqlRows(response: SparqlResponse): CellarSparqlRow[] {
  const bindings = response.results?.bindings ?? [];
  return aggregateCellarRows(bindings);
}

async function enrichOjContentTitles(rows: CellarSparqlRow[]): Promise<void> {
  const ojBases = [
    ...new Set(
      rows
        .map((row) => (row.sameAs ? ojBaseUriFromSameAs(row.sameAs) : null))
        .filter((value): value is string => Boolean(value)),
    ),
  ];

  if (ojBases.length === 0) return;

  const valuesClause = ojBases.map((uri) => `<${uri}>`).join(" ");
  const query = `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?ojBase ?contentWork ?titleNl ?titleEn ?celex ?ojRef WHERE {
  VALUES ?ojBase { ${valuesClause} }
  ?contentWork owl:sameAs ?ojBase .
  OPTIONAL { ?contentWork cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?contentWork cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?contentWork ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  OPTIONAL {
    ?exprEn cdm:expression_belongs_to_work ?contentWork ;
            cdm:expression_title ?titleEn .
    FILTER(lang(?titleEn) = "en")
  }
}`.trim();

  const response = await executeCellarSparql(query);
  const contentByOjBase = new Map<
    string,
    {
      titleNl?: string;
      titleEn?: string;
      celex?: string;
      ojRef?: string;
    }
  >();

  for (const binding of response.results?.bindings ?? []) {
    const ojBase = binding.ojBase?.value;
    if (!ojBase) continue;
    const existing = contentByOjBase.get(ojBase) ?? {};
    const titleNl = cleanTitle(binding.titleNl?.value);
    const titleEn = cleanTitle(binding.titleEn?.value);
    if (titleNl) existing.titleNl = titleNl;
    if (titleEn) existing.titleEn = titleEn;
    if (binding.celex?.value) existing.celex = binding.celex.value;
    if (binding.ojRef?.value) existing.ojRef = binding.ojRef.value;
    contentByOjBase.set(ojBase, existing);
  }

  for (const row of rows) {
    if (!row.sameAs) continue;
    const ojBase = ojBaseUriFromSameAs(row.sameAs);
    if (!ojBase) continue;
    const content = contentByOjBase.get(ojBase);
    if (!content) continue;
    row.contentTitleNl = content.titleNl;
    row.contentTitleEn = content.titleEn;
    row.contentCelex = content.celex;
    row.contentOjRef = content.ojRef;
  }
}

export async function fetchCellarDocuments(options: {
  source: Extract<EuropeanSource, "eur_lex" | "cellar" | "official_journal">;
  dateFrom?: string;
  limit?: number;
  offset?: number;
  requireTitleOrCelex?: boolean;
}): Promise<Document[]> {
  const resourceTypes = CELLAR_RESOURCE_TYPES[options.source];
  const query = buildCellarWorksQuery({
    resourceTypes,
    dateFrom: options.dateFrom,
    limit: options.limit,
    offset: options.offset,
    requireTitleOrCelex: options.requireTitleOrCelex,
  });
  const response = await executeCellarSparql(query);
  const rows = parseCellarSparqlRows(response);
  await enrichOjContentTitles(rows);
  return rows
    .filter((row) => row.work)
    .map((row) => normalizeCellarRow(row, options.source));
}

export function resolveCellarTitles(row: CellarSparqlRow): {
  title: string;
  titleNl: string | null;
  titleEn: string | null;
  originalTitle: string | null;
} {
  const titleNl =
    cleanTitle(row.titleNl) ?? cleanTitle(row.contentTitleNl) ?? null;
  const titleEn =
    cleanTitle(row.title) ?? cleanTitle(row.contentTitleEn) ?? null;

  const celex = row.celex ?? row.contentCelex ?? null;
  const comNumber = buildComNumber(celex) ?? parseComFromSameAs(row.sameAs);
  const ojHuman = parseOjHumanRef(row.sameAs);
  const ojRefLabel = row.ojRef ?? row.contentOjRef ?? ojHuman?.label ?? null;

  const fallback =
    (celex ? `EUR-Lex ${celex}` : null) ??
    comNumber ??
    (ojRefLabel ? `Publicatieblad ${ojRefLabel}` : null) ??
    (ojHuman ? buildOjFallbackTitle(ojHuman, row.date) : null) ??
    cellarUuidFromWorkUri(row.work) ??
    "EU-document";

  const title = titleNl ?? titleEn ?? fallback;
  const displayTitleEn = titleEn ?? (titleNl ? null : fallback);
  const originalTitle = titleNl ?? titleEn ?? null;

  return {
    title,
    titleNl,
    titleEn: displayTitleEn,
    originalTitle,
  };
}

export function normalizeCellarRow(
  row: CellarSparqlRow,
  source: Extract<EuropeanSource, "eur_lex" | "cellar" | "official_journal">,
): Document {
  const cellarUuid = cellarUuidFromWorkUri(row.work);
  const typeCode = resourceTypeCode(row.resourceType);
  const documentType = mapResourceTypeToEuDocumentType(typeCode);
  const { title, titleNl, titleEn, originalTitle } = resolveCellarTitles(row);
  const publishedAt = toIsoDate(row.date);
  const celex = row.celex ?? row.contentCelex ?? null;
  const comNumber = buildComNumber(celex) ?? parseComFromSameAs(row.sameAs);
  const ojHuman = parseOjHumanRef(row.sameAs);
  const externalId = celex ?? ojHuman?.identifier ?? cellarUuid ?? row.work;
  const euStatus: EuStatus =
    documentType === "official_journal_publication" ? "published" : "in_progress";
  const pdfUrl = buildCellarPdfUrl(row.manifestation);
  const htmlUrl = buildEurLexHtmlUrl({
    celex,
    cellarUuid,
    sameAs: row.sameAs ?? null,
    ojRef: ojHuman,
    preferLanguage: "NL",
  });
  const ojRefLabel = row.ojRef ?? row.contentOjRef ?? ojHuman?.label ?? null;
  const summary =
    originalTitle && originalTitle !== title
      ? originalTitle
      : [titleEn !== title ? titleEn : null, comNumber, celex, ojRefLabel]
          .filter(Boolean)
          .join(" · ") || title;
  // Cellar titles often cite OJ act numbers (`(EU) 2015/2302`) — never treat
  // bare year/number as OEIL procedure ids. Only accept typed procedure refs.
  const procedureId = extractProcedureIdFromText(
    [title, titleEn, titleNl, summary, comNumber].filter(Boolean).join(" "),
    null,
    { allowBare: false },
  );

  return {
    id: `${source}-${externalId}`,
    externalId,
    source,
    title,
    titleEn,
    titleNl,
    documentType,
    publishedAt,
    modifiedAt: publishedAt,
    organisation:
      documentType === "official_journal_publication"
        ? "Publications Office"
        : documentType === "council_document"
          ? "Raad van de Europese Unie"
          : "Europese Commissie",
    author:
      documentType === "official_journal_publication"
        ? "Publications Office"
        : "Europese Commissie",
    summary,
    bodyText: [
      title,
      titleEn,
      titleNl,
      celex,
      comNumber,
      procedureId,
      ojRefLabel,
      typeCode,
    ]
      .filter(Boolean)
      .join(". "),
    sourceUrl: htmlUrl,
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {
      cellarWorkUri: row.work,
      resourceType: typeCode,
      liveSource: true,
      adapterVersion: EU_CELLAR_ADAPTER_VERSION,
      htmlUrl,
      ...(pdfUrl ? { pdfUrl, contentType: "application/pdf" } : {}),
      ...(ojRefLabel ? { ojReference: ojRefLabel } : {}),
      ...(originalTitle ? { originalTitle } : {}),
      ...(row.sameAs ? { cellarSameAs: row.sameAs } : {}),
      ...(procedureId ? { extractedProcedureId: procedureId } : {}),
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    celexNumber: celex,
    comNumber,
    cellarUuid,
    procedureId: procedureId ?? undefined,
    legislativeStage: mapToLegislativeStage(documentType),
    procedureType:
      documentType === "commission_proposal"
        ? "ordinary_legislative_procedure"
        : undefined,
    accessStatus: "public",
    euStatus,
  };
}
