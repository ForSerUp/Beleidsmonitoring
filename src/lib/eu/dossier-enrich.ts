import { processEuSyncDocuments } from "@/lib/eu/dossier-service";
import { inferProcedureTypeFromDossier } from "@/lib/eu/dossier-overview";
import {
  executeCellarSparql,
  fetchCellarDocuments,
  normalizeCellarRow,
  parseCellarSparqlRows,
} from "@/lib/sources/eu/cellar-sparql";
import { filterEuDocuments } from "@/lib/eu/ingestion";
import { deduplicateEuDocuments } from "@/lib/eu/dedup";
import { searchHaveYourSayByText } from "@/lib/sources/eu/have-your-say";
import {
  enrichEpOpenDataRows,
  epProcedureUrl,
  epSourceUrlForDocument,
  epTitlesFromRow,
  extractComNumberFromEpRow,
  extractComNumberFromText,
  extractEpCommittee,
  extractEpAttachmentUrls,
  extractEpRapporteur,
  extractProcedureIdFromEpRow,
  extractProcedureIdFromText,
  extractRelatedEpIdentifiers,
  fetchEpDocumentDetail,
  fetchEpOpenData,
  mapEpProcessTypeToProcedureType,
  mapEpWorkTypeToDocumentType,
  type EpOpenDataRow,
} from "@/lib/sources/eu/ep-open-data-client";
import { toIsoDate } from "@/lib/sources/normalize";
import type { Document, EpCommittee, EuDocumentType, LegislativeDossier } from "@/lib/types";

const ENRICH_CELEX_LIMIT = 5;
const ENRICH_PROCEDURE_LIMIT = 25;
const ENRICH_HYS_LIMIT = 12;
const ENRICH_EP_LIMIT = 24;
const ENRICH_TITLE_CELLAR_LIMIT = 15;
const TITLE_OVERLAP_THRESHOLD = 0.32;
const EP_TITLE_MATCH_THRESHOLD = 0.45;

const STOPWORDS = new Set([
  "de",
  "het",
  "een",
  "en",
  "van",
  "voor",
  "over",
  "tot",
  "met",
  "op",
  "in",
  "aan",
  "the",
  "of",
  "on",
  "for",
  "and",
  "to",
  "a",
  "an",
  "report",
  "verslag",
  "draft",
  "ontwerp",
  "group",
  "annual",
  "jaarverslag",
  "controle",
  "control",
]);

export interface DossierEnrichInput {
  dossierId: string;
  celexNumber?: string | null;
  comNumber?: string | null;
  procedureId?: string | null;
  title?: string | null;
  titleEn?: string | null;
  /** Extra CELEX numbers to look up (e.g. known OJ act). */
  extraCelex?: string[];
  /** Seed EP identifiers already linked (walk adopts graph). */
  seedEpIdentifiers?: string[];
  committee?: string | null;
}

export interface EnrichAttempt {
  source: string;
  status: "ok" | "empty" | "error" | "skipped";
  fetched: number;
  detail?: string;
}

export interface DossierEnrichResult {
  documents: Document[];
  dossier: LegislativeDossier | null;
  fetched: number;
  linked: number;
  sources: string[];
  attempts: EnrichAttempt[];
  linkedFromCatalog: number;
}

function titleWords(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 3 && !STOPWORDS.has(w)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const word of a) {
    if (b.has(word)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** COM(2022) 304 final → 52022PC0304 */
export function comNumberToCelex(comNumber: string | null | undefined): string | null {
  if (!comNumber) return null;
  const match = comNumber.match(/COM\s*\(\s*(\d{4})\s*\)\s*(\d+)/i);
  if (!match) return null;
  const year = match[1]!;
  const num = String(Number(match[2])).padStart(4, "0");
  return `5${year}PC${num}`;
}

function procedureIdVariants(procedureId: string): string[] {
  const trimmed = procedureId.trim();
  if (!trimmed || trimmed === "onbekend") return [];
  const variants = new Set<string>([trimmed]);
  const bare = trimmed.replace(/\([^)]+\)\s*$/, "").trim();
  if (bare) {
    variants.add(bare);
    variants.add(bare.replace("/", "-"));
    variants.add(bare.replace("-", "/"));
  }
  return [...variants];
}

function processIdFromProcedure(procedureId: string): string | null {
  const match = procedureId.trim().match(/^(\d{4})[/-](\d+)/);
  return match ? `${match[1]}/${match[2]}` : null;
}

function yearFromProcedure(procedureId: string): number | null {
  const match = procedureId.trim().match(/^(\d{4})[/-]/);
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function yearsToScan(procedureId: string | null | undefined, title: string): number[] {
  const years = new Set<number>();
  const fromProc = procedureId ? yearFromProcedure(procedureId) : null;
  if (fromProc) {
    years.add(fromProc);
    years.add(fromProc + 1);
  }
  const titleYear = title.match(/\b(20\d{2})\b/);
  if (titleYear) {
    const y = Number(titleYear[1]);
    years.add(y);
    years.add(y + 1);
  }
  const current = new Date().getFullYear();
  years.add(current);
  years.add(current - 1);
  return [...years].filter((y) => y >= 2018 && y <= current + 1).sort((a, b) => b - a);
}

function buildCelexLookupQuery(celex: string): string {
  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype ?sameAs ?ojRef ?manifestation WHERE {
  {
    ?work cdm:resource_legal_id_celex ?celex .
    FILTER(STR(?celex) = "${celex.replace(/"/g, "")}")
  }
  UNION {
    ?work owl:sameAs <http://publications.europa.eu/resource/celex/${celex.replace(/"/g, "")}> .
    OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  }
  ?work cdm:work_date_document ?date .
  OPTIONAL { ?work cdm:work_has_resource-type ?rtype . }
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
}
ORDER BY DESC(?date)
LIMIT ${ENRICH_CELEX_LIMIT}`.trim();
}

function buildProcedureLookupQuery(procedureId: string): string {
  const safe = procedureId.replace(/"/g, "");
  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype ?sameAs ?ojRef ?manifestation WHERE {
  {
    ?proc cdm:resource_legal_id_procedure "${safe}" .
    ?work cdm:work_part_of_procedure ?proc .
  }
  UNION {
    ?work cdm:resource_legal_id_procedure "${safe}" .
  }
  ?work cdm:work_date_document ?date .
  OPTIONAL { ?work cdm:work_has_resource-type ?rtype . }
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
}
ORDER BY DESC(?date)
LIMIT ${ENRICH_PROCEDURE_LIMIT}`.trim();
}

function buildTitleLookupQuery(words: string[]): string {
  const filters = words
    .slice(0, 4)
    .map((w) => `CONTAINS(LCASE(STR(?titleEn)), "${w.replace(/"/g, "").toLowerCase()}")`)
    .join(" && ");
  return `
PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
SELECT ?work ?date ?titleEn ?titleNl ?celex ?rtype ?sameAs ?ojRef ?manifestation WHERE {
  ?work cdm:work_date_document ?date .
  ?exprEn cdm:expression_belongs_to_work ?work ;
          cdm:expression_title ?titleEn .
  FILTER(lang(?titleEn) = "en")
  FILTER(${filters})
  OPTIONAL { ?work cdm:work_has_resource-type ?rtype . }
  OPTIONAL { ?work cdm:resource_legal_id_celex ?celex . }
  OPTIONAL { ?work cdm:resource_legal_reference_oj ?ojRef . }
  OPTIONAL { ?work owl:sameAs ?sameAs . }
  OPTIONAL {
    ?exprNl cdm:expression_belongs_to_work ?work ;
            cdm:expression_title ?titleNl .
    FILTER(lang(?titleNl) = "nl")
  }
  OPTIONAL {
    ?work cdm:signature_digital_signs_manifestation ?manifestation .
  }
}
ORDER BY DESC(?date)
LIMIT ${ENRICH_TITLE_CELLAR_LIMIT}`.trim();
}

async function fetchByCelex(celex: string): Promise<Document[]> {
  const response = await executeCellarSparql(buildCelexLookupQuery(celex));
  const rows = parseCellarSparqlRows(response);
  return rows
    .filter((row) => row.work)
    .map((row) => normalizeCellarRow(row, "eur_lex"));
}

async function fetchByProcedure(procedureId: string): Promise<Document[]> {
  const response = await executeCellarSparql(buildProcedureLookupQuery(procedureId));
  const rows = parseCellarSparqlRows(response);
  return rows
    .filter((row) => row.work)
    .map((row) => normalizeCellarRow(row, "cellar"));
}

async function fetchByTitleWords(words: string[]): Promise<Document[]> {
  if (words.length < 2) return [];
  const response = await executeCellarSparql(buildTitleLookupQuery(words));
  const rows = parseCellarSparqlRows(response);
  return rows
    .filter((row) => row.work)
    .map((row) => normalizeCellarRow(row, "cellar"));
}

function normalizeEpRowToDocument(row: EpOpenDataRow): Document {
  const identifier = row.identifier ?? row.id ?? "unknown";
  const { title, titleNl, titleEn } = epTitlesFromRow(row);
  const publishedAt = toIsoDate(
    typeof row.document_date === "string" ? row.document_date : new Date().toISOString(),
  );
  const documentType = mapEpWorkTypeToDocumentType(row.work_type) as EuDocumentType;
  const procedureId = extractProcedureIdFromEpRow(row);
  const comNumber = extractComNumberFromEpRow(row);
  const committeeCode = extractEpCommittee(row);
  const rapporteur = extractEpRapporteur(row);
  const { pdfUrl, docxUrl, htmlUrl } = extractEpAttachmentUrls(row);
  const publicLabel = typeof row.label === "string" ? row.label : String(identifier);
  const contentType = docxUrl
    ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    : htmlUrl
      ? "text/html"
      : pdfUrl
        ? "application/pdf"
        : null;

  return {
    id: `ep-od-${String(identifier).replace(/[^a-zA-Z0-9-]/g, "-")}`,
    externalId: String(identifier),
    source: "ep_open_data",
    title,
    titleEn: titleEn ?? (titleNl ? title : null),
    titleNl,
    documentType,
    publishedAt,
    modifiedAt: publishedAt,
    organisation: "Europees Parlement",
    author: "Europees Parlement",
    summary: titleNl && titleEn && titleEn !== titleNl ? titleEn : title,
    bodyText: [title, titleNl, titleEn, row.work_type, procedureId, comNumber]
      .filter(Boolean)
      .join(". "),
    sourceUrl:
      htmlUrl ??
      epSourceUrlForDocument({
        identifier: String(identifier),
        procedureId,
      }),
    topics: [],
    politicalParty: null,
    politician: null,
    committee: (committeeCode as EpCommittee) ?? null,
    rapporteur,
    metadata: {
      workType: row.work_type ?? null,
      epUri: row.id ?? null,
      processType: row.process_type ?? null,
      liveSource: true,
      accessMethod: "ep_open_data_enrich",
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(docxUrl ? { docxUrl } : {}),
      ...(htmlUrl ? { htmlUrl } : {}),
      ...(contentType ? { contentType } : {}),
      ...(procedureId ? { epProcedureId: procedureId } : {}),
      ...(comNumber ? { comNumber } : {}),
    },
    createdAt: publishedAt,
    monitoringArea: "EU",
    epDocumentNumber: publicLabel,
    procedureId: procedureId ?? undefined,
    comNumber: comNumber ?? undefined,
    legislativeStage: "european_parliament",
    procedureType: mapEpProcessTypeToProcedureType(row.process_type, procedureId),
    accessStatus: "public",
    euStatus: "in_progress",
  };
}

/** Walk adopts / foresees_change_of from seed EP identifiers. */
async function fetchEpRelatedGraph(seedIds: string[]): Promise<Document[]> {
  const queue = [
    ...new Set(
      seedIds.map((id) => id.replace(/^eli\/dl\/doc\//i, "").trim()).filter(Boolean),
    ),
  ];
  const seen = new Set<string>();
  const rows: EpOpenDataRow[] = [];

  while (queue.length > 0 && rows.length < ENRICH_EP_LIMIT) {
    const ident = queue.shift()!;
    if (seen.has(ident.toLowerCase())) continue;
    seen.add(ident.toLowerCase());

    const detail = await fetchEpDocumentDetail(ident);
    if (!detail) continue;
    rows.push(detail);

    for (const related of extractRelatedEpIdentifiers(detail)) {
      if (!seen.has(related.toLowerCase())) queue.push(related);
    }
  }

  return rows.map(normalizeEpRowToDocument);
}

/**
 * EP Open Data ignores process_id filters on list endpoints — so we scan
 * recent years, force-detail enrich, then keep procedure or strong title matches.
 */
async function fetchEpByProcedureOrTitle(options: {
  procedureId?: string | null;
  titleWords: Set<string>;
  committee?: string | null;
}): Promise<Document[]> {
  const years = yearsToScan(options.procedureId, [...options.titleWords].join(" "));
  const endpoints = ["committee-documents", "plenary-documents", "adopted-texts"] as const;
  const listRows: EpOpenDataRow[] = [];

  for (const year of years.slice(0, 3)) {
    for (const endpoint of endpoints) {
      try {
        const rows = await fetchEpOpenData(endpoint, { year, limit: 40, offset: 0 });
        listRows.push(...rows);
      } catch {
        // Endpoint/year unavailable — skip.
      }
      if (options.procedureId) {
        const processId = processIdFromProcedure(options.procedureId);
        if (processId) {
          try {
            const byProcess = await fetchEpOpenData(endpoint, {
              process_id: processId.replace("/", "-"),
              limit: 20,
            });
            listRows.push(...byProcess);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  const unique = new Map<string, EpOpenDataRow>();
  for (const row of listRows) {
    const key = row.identifier ?? row.id;
    if (!key || unique.has(String(key))) continue;
    unique.set(String(key), row);
  }

  const candidates = [...unique.values()]
    .map((row) => {
      const titles = epTitlesFromRow(row);
      const overlap = jaccard(options.titleWords, titleWords(titles.title));
      return { row, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 60)
    .map((item) => item.row);

  const enriched = await enrichEpOpenDataRows(candidates, 5);
  const target = options.procedureId?.trim().toLowerCase() ?? "";
  const targetBare = options.procedureId
    ? processIdFromProcedure(options.procedureId)?.toLowerCase() ?? ""
    : "";

  return enriched
    .map(normalizeEpRowToDocument)
    .filter((doc) => {
      const proc = doc.procedureId?.trim().toLowerCase();
      if (target && proc) {
        const bare = processIdFromProcedure(proc)?.toLowerCase() ?? "";
        if (proc === target || (bare && bare === targetBare)) return true;
      }
      const overlap = jaccard(
        options.titleWords,
        titleWords(doc.titleEn ?? doc.titleNl ?? doc.title),
      );
      if (overlap >= EP_TITLE_MATCH_THRESHOLD) {
        if (options.committee && doc.committee && doc.committee !== options.committee) {
          return overlap >= 0.6;
        }
        return true;
      }
      return false;
    })
    .slice(0, ENRICH_EP_LIMIT);
}

function hysSearchQueries(input: DossierEnrichInput): string[] {
  const queries: string[] = [];
  if (input.comNumber) {
    const match = input.comNumber.match(/COM\s*\(\s*(\d{4})\s*\)\s*(\d+)/i);
    if (match) queries.push(`COM(${match[1]}) ${Number(match[2])}`);
  }
  const title = input.titleEn ?? input.title;
  if (title) {
    const words = [...titleWords(title)].slice(0, 5);
    if (words.length >= 2) queries.push(words.slice(0, 4).join(" "));
  }
  return [...new Set(queries)].slice(0, 2);
}

function documentMatchesDossier(
  doc: Document,
  dossier: LegislativeDossier,
  dossierTitleWords: Set<string>,
): boolean {
  if (
    dossier.procedureId &&
    dossier.procedureId !== "onbekend" &&
    doc.procedureId &&
    doc.procedureId.toLowerCase() === dossier.procedureId.toLowerCase()
  ) {
    return true;
  }
  if (
    dossier.celexNumber &&
    doc.celexNumber &&
    dossier.celexNumber.toLowerCase() === doc.celexNumber.toLowerCase()
  ) {
    return true;
  }
  if (
    dossier.comNumber &&
    doc.comNumber &&
    dossier.comNumber.toLowerCase() === doc.comNumber.toLowerCase()
  ) {
    return true;
  }

  if (doc.source === "have_your_say") {
    // Never attach HYS to INI / EP-only dossiers without COM.
    if (!dossier.comNumber && /\((INI|INL|NLE)\)/i.test(dossier.procedureId ?? "")) {
      return false;
    }
    const ref = typeof doc.metadata?.reference === "string" ? doc.metadata.reference : "";
    if (dossier.comNumber && ref) {
      const comMatch = dossier.comNumber.match(/COM\s*\(\s*(\d{4})\s*\)\s*(\d+)/i);
      if (
        comMatch &&
        ref.includes(comMatch[1]!) &&
        ref.includes(String(Number(comMatch[2])))
      ) {
        return true;
      }
    }
    const overlap = jaccard(dossierTitleWords, titleWords(doc.titleEn ?? doc.title));
    return overlap >= 0.5;
  }

  if (doc.metadata?.accessMethod === "ep_open_data_enrich" || doc.source === "ep_open_data") {
    const overlap = jaccard(dossierTitleWords, titleWords(doc.titleEn ?? doc.titleNl ?? doc.title));
    return overlap >= EP_TITLE_MATCH_THRESHOLD;
  }

  return false;
}

function stampForDossier(doc: Document, dossier: LegislativeDossier): Document {
  const next = { ...doc, dossierId: dossier.id };
  if ((!next.procedureId || next.procedureId === "onbekend") && dossier.procedureId !== "onbekend") {
    next.procedureId = dossier.procedureId;
  }
  if (!next.comNumber && dossier.comNumber) next.comNumber = dossier.comNumber;
  if (!next.celexNumber && dossier.celexNumber) next.celexNumber = dossier.celexNumber;
  if (
    (!next.procedureType || next.procedureType === "ordinary_legislative_procedure") &&
    dossier.procedureType !== "ordinary_legislative_procedure"
  ) {
    next.procedureType = dossier.procedureType;
  }
  return next;
}

function collectCatalogMatches(
  dossier: LegislativeDossier,
  existingDocuments: Document[],
  dossierTitleWords: Set<string>,
): Document[] {
  return existingDocuments
    .filter((doc) => doc.dossierId !== dossier.id)
    .filter((doc) => documentMatchesDossier(doc, dossier, dossierTitleWords))
    .map((doc) => stampForDossier(doc, dossier));
}

function resolveIdentifiersFromCatalog(
  input: DossierEnrichInput,
  dossier: LegislativeDossier | null,
  existingDocuments: Document[],
): DossierEnrichInput {
  const linked = dossier
    ? existingDocuments.filter((d) => d.dossierId === dossier.id)
    : [];
  const seedEp = new Set(input.seedEpIdentifiers ?? []);
  for (const doc of linked) {
    if (doc.source === "ep_open_data" && doc.externalId) seedEp.add(doc.externalId);
    if (doc.epDocumentNumber) seedEp.add(doc.epDocumentNumber);
  }

  let procedureId = input.procedureId ?? dossier?.procedureId ?? null;
  if (!procedureId || procedureId === "onbekend" || !isPlausibleStoredProcedure(procedureId)) {
    for (const doc of linked) {
      if (doc.procedureId && doc.procedureId !== "onbekend" && isPlausibleStoredProcedure(doc.procedureId)) {
        procedureId = doc.procedureId;
        break;
      }
      const fromText = extractProcedureIdFromText(`${doc.title} ${doc.bodyText} ${doc.summary ?? ""}`);
      if (fromText) {
        procedureId = fromText;
        break;
      }
    }
  }
  if (procedureId && !isPlausibleStoredProcedure(procedureId)) {
    procedureId = "onbekend";
  }

  let comNumber =
    input.comNumber ??
    dossier?.comNumber ??
    linked.find((d) => d.comNumber)?.comNumber ??
    null;
  if (!comNumber) {
    for (const doc of linked) {
      const fromText = extractComNumberFromText(`${doc.title} ${doc.bodyText} ${doc.summary ?? ""}`);
      if (fromText) {
        comNumber = fromText;
        break;
      }
    }
  }
  if (!comNumber) {
    const fromTitles = extractComNumberFromText(
      [input.title, input.titleEn, dossier?.title, dossier?.titleNl, dossier?.titleEn]
        .filter(Boolean)
        .join(" "),
    );
    if (fromTitles) comNumber = fromTitles;
  }

  if (!procedureId || procedureId === "onbekend") {
    const fromTitles = extractProcedureIdFromText(
      [input.title, input.titleEn, dossier?.title, dossier?.titleNl, dossier?.titleEn]
        .filter(Boolean)
        .join(" "),
    );
    if (fromTitles) procedureId = fromTitles;
  }

  return {
    ...input,
    procedureId,
    celexNumber:
      input.celexNumber ??
      dossier?.celexNumber ??
      linked.find((d) => d.celexNumber)?.celexNumber ??
      null,
    comNumber,
    title: input.title ?? dossier?.titleNl ?? dossier?.title ?? null,
    titleEn: input.titleEn ?? dossier?.titleEn ?? null,
    committee:
      input.committee ??
      dossier?.responsibleCommittee ??
      linked.find((d) => d.committee)?.committee ??
      null,
    seedEpIdentifiers: [...seedEp],
  };
}

function isPlausibleStoredProcedure(procedureId: string): boolean {
  // Reject Council-doc lookalikes like 0193/2025(COD) where the "year" is not a year.
  return /^((?:19|20)\d{2})\/\d{1,4}(?:\([A-Z]{2,4}\))?$/i.test(procedureId.trim());
}

/**
 * Re-queries Cellar/EUR-Lex/HYS/EP for works linked to a dossier's identifiers,
 * walks EP related-document graphs, merges local catalog matches, then re-links
 * documents to the target dossier. Never invents documents.
 */
export async function enrichDossierFromSources(
  input: DossierEnrichInput,
  existingDocuments: Document[],
  existingDossiers: LegislativeDossier[],
): Promise<DossierEnrichResult> {
  const attempts: EnrichAttempt[] = [];
  const fetchedDocs: Document[] = [];
  const sources: string[] = [];
  const targetDossier = existingDossiers.find((d) => d.id === input.dossierId) ?? null;
  let resolved = resolveIdentifiersFromCatalog(input, targetDossier, existingDocuments);

  // Seed EP details often carry COM/procedure only in multilingual title_alternative.
  // Fetch them before Cellar CELEX lookups so we don't skip the Commission proposal.
  const seedDetailIds = [...new Set(resolved.seedEpIdentifiers ?? [])].slice(0, 6);
  if (
    seedDetailIds.length > 0 &&
    (!resolved.comNumber ||
      !resolved.procedureId ||
      resolved.procedureId === "onbekend" ||
      !isPlausibleStoredProcedure(resolved.procedureId))
  ) {
    try {
      const seedRows = await Promise.all(seedDetailIds.map((id) => fetchEpDocumentDetail(id)));
      const seedDocs = seedRows.filter(Boolean).map((row) => normalizeEpRowToDocument(row!));
      if (seedDocs.length > 0) {
        fetchedDocs.push(...seedDocs);
        resolved = resolveIdentifiersFromCatalog(
          {
            ...resolved,
            procedureId: resolved.procedureId,
            comNumber: resolved.comNumber,
          },
          targetDossier,
          [
            ...existingDocuments,
            ...seedDocs.map((d) =>
              targetDossier ? { ...d, dossierId: targetDossier.id } : d,
            ),
          ],
        );
        attempts.push({
          source: "EP seed-detail",
          status:
            resolved.comNumber ||
            (resolved.procedureId && resolved.procedureId !== "onbekend")
              ? "ok"
              : "empty",
          fetched: seedDocs.length,
          detail: [resolved.procedureId, resolved.comNumber].filter(Boolean).join(" · "),
        });
        if (resolved.comNumber || (resolved.procedureId && resolved.procedureId !== "onbekend")) {
          sources.push("EP seed-detail");
        }
      }
    } catch (error) {
      attempts.push({
        source: "EP seed-detail",
        status: "error",
        fetched: 0,
        detail: error instanceof Error ? error.message : "mislukt",
      });
    }
  }

  const dossierTitleWords = titleWords(
    resolved.titleEn ?? resolved.title ?? targetDossier?.titleEn ?? targetDossier?.title ?? "",
  );

  // 1) Local catalog
  let linkedFromCatalog = 0;
  if (targetDossier) {
    const catalogMatches = collectCatalogMatches(
      targetDossier,
      existingDocuments,
      dossierTitleWords,
    );
    linkedFromCatalog = catalogMatches.length;
    fetchedDocs.push(...catalogMatches);
    attempts.push({
      source: "Lokale catalogus",
      status: catalogMatches.length > 0 ? "ok" : "empty",
      fetched: catalogMatches.length,
      detail:
        catalogMatches.length > 0
          ? `${catalogMatches.length} bestaand(e) document(en) herkoppeld`
          : "Geen ongecoppelde matches",
    });
    if (catalogMatches.length > 0) sources.push("Lokale catalogus");
  } else {
    attempts.push({
      source: "Lokale catalogus",
      status: "skipped",
      fetched: 0,
      detail: "Dossier niet gevonden",
    });
  }

  // 2) CELEX
  const celexToQuery = new Set<string>();
  if (resolved.celexNumber) celexToQuery.add(resolved.celexNumber);
  for (const extra of resolved.extraCelex ?? []) {
    if (extra) celexToQuery.add(extra);
  }
  const derivedCelex = comNumberToCelex(resolved.comNumber);
  if (derivedCelex) celexToQuery.add(derivedCelex);

  let celexFetched = 0;
  const celexErrors: string[] = [];
  for (const celex of celexToQuery) {
    try {
      const docs = await fetchByCelex(celex);
      celexFetched += docs.length;
      fetchedDocs.push(...docs);
      if (docs.length > 0) sources.push(`CELEX ${celex}`);
    } catch (error) {
      console.warn(`[dossier-enrich] CELEX ${celex} failed:`, error);
      celexErrors.push(celex);
    }
  }
  if (celexToQuery.size === 0) {
    attempts.push({
      source: "Cellar / EUR-Lex (CELEX)",
      status: "skipped",
      fetched: 0,
      detail: "Geen CELEX/COM beschikbaar",
    });
  } else {
    attempts.push({
      source: "Cellar / EUR-Lex (CELEX)",
      status: celexErrors.length === celexToQuery.size ? "error" : celexFetched > 0 ? "ok" : "empty",
      fetched: celexFetched,
      detail: [...celexToQuery].join(", "),
    });
  }

  // 3) Procedure in Cellar — typed id first; bare variants only if empty
  const procVariants =
    resolved.procedureId && resolved.procedureId !== "onbekend"
      ? procedureIdVariants(resolved.procedureId)
      : [];
  let procedureFetched = 0;
  if (procVariants.length === 0) {
    attempts.push({
      source: "Cellar (procedure)",
      status: "skipped",
      fetched: 0,
      detail: "Geen procedure-ID",
    });
  } else {
    let procError: string | null = null;
    const primary = procVariants[0]!;
    const rest = procVariants.slice(1);
    for (const variant of [primary, ...rest]) {
      try {
        const docs = await fetchByProcedure(variant);
        procedureFetched += docs.length;
        fetchedDocs.push(...docs);
        if (docs.length > 0) {
          sources.push(`Procedure ${variant}`);
          break; // enough — avoid extra SPARQL round-trips
        }
      } catch (error) {
        console.warn(`[dossier-enrich] procedure ${variant} failed:`, error);
        procError = error instanceof Error ? error.message : "mislukt";
      }
    }
    attempts.push({
      source: "Cellar (procedure)",
      status: procError && procedureFetched === 0 ? "error" : procedureFetched > 0 ? "ok" : "empty",
      fetched: procedureFetched,
      detail: procError ?? procVariants.join(" · "),
    });
  }

  // 4) Cellar title search — skip when CELEX/procedure already yielded docs
  // (CONTAINS title queries often burn 45s and time out on Vercel).
  if (celexFetched > 0 || procedureFetched > 0) {
    attempts.push({
      source: "Cellar (titel)",
      status: "skipped",
      fetched: 0,
      detail: "Overgeslagen — al treffers via CELEX/procedure",
    });
  } else if (dossierTitleWords.size >= 2) {
    try {
      const titleDocs = await fetchByTitleWords([...dossierTitleWords]);
      const filtered = targetDossier
        ? titleDocs.filter((doc) => {
            const overlap = jaccard(dossierTitleWords, titleWords(doc.titleEn ?? doc.title));
            return overlap >= TITLE_OVERLAP_THRESHOLD;
          })
        : [];
      fetchedDocs.push(...filtered);
      attempts.push({
        source: "Cellar (titel)",
        status: filtered.length > 0 ? "ok" : "empty",
        fetched: filtered.length,
        detail: [...dossierTitleWords].slice(0, 4).join(" "),
      });
      if (filtered.length > 0) sources.push("Cellar titel");
    } catch (error) {
      attempts.push({
        source: "Cellar (titel)",
        status: "error",
        fetched: 0,
        detail: error instanceof Error ? error.message : "mislukt",
      });
    }
  } else {
    attempts.push({
      source: "Cellar (titel)",
      status: "skipped",
      fetched: 0,
      detail: "Titel te kort",
    });
  }

  // 5) COM fallback
  if (celexFetched === 0 && procedureFetched === 0 && resolved.comNumber) {
    try {
      const recent = await fetchCellarDocuments({
        source: "eur_lex",
        limit: 40,
        requireTitleOrCelex: true,
      });
      const comLower = resolved.comNumber.toLowerCase();
      const matched = recent.filter((doc) => doc.comNumber?.toLowerCase() === comLower);
      fetchedDocs.push(...matched);
      attempts.push({
        source: "EUR-Lex COM-scan",
        status: matched.length > 0 ? "ok" : "empty",
        fetched: matched.length,
      });
      if (matched.length > 0) sources.push("EUR-Lex COM-match");
    } catch (error) {
      console.warn("[dossier-enrich] COM fallback failed:", error);
      attempts.push({
        source: "EUR-Lex COM-scan",
        status: "error",
        fetched: 0,
        detail: error instanceof Error ? error.message : "mislukt",
      });
    }
  }

  // 6) Have Your Say — skip for pure EP own-initiative shells (no COM / no COD path)
  const looksLikeIni =
    (resolved.procedureId &&
      isPlausibleStoredProcedure(resolved.procedureId) &&
      /\((INI|INL|NLE)\)/i.test(resolved.procedureId)) ||
    ((!resolved.procedureId ||
      resolved.procedureId === "onbekend" ||
      !isPlausibleStoredProcedure(resolved.procedureId)) &&
      !resolved.comNumber &&
      !resolved.celexNumber &&
      (resolved.seedEpIdentifiers?.length ?? 0) > 0 &&
      !extractProcedureIdFromText(
        [resolved.title, resolved.titleEn].filter(Boolean).join(" "),
      ) &&
      !extractComNumberFromText(
        [resolved.title, resolved.titleEn].filter(Boolean).join(" "),
      ));
  const hysQueries = looksLikeIni ? [] : hysSearchQueries(resolved);
  if (hysQueries.length === 0) {
    attempts.push({
      source: "Have Your Say",
      status: "skipped",
      fetched: 0,
      detail: looksLikeIni
        ? "Niet van toepassing (INI/EP-eigen initiatief zonder COM)"
        : "Geen zoektekst (titel/COM)",
    });
  } else {
    let hysFetched = 0;
    let hysError: string | null = null;
    for (const query of hysQueries) {
      try {
        const docs = await searchHaveYourSayByText(query, { limit: ENRICH_HYS_LIMIT });
        const filtered = targetDossier
          ? docs.filter((doc) => documentMatchesDossier(doc, targetDossier, dossierTitleWords))
          : [];
        hysFetched += filtered.length;
        fetchedDocs.push(...filtered);
      } catch (error) {
        console.warn("[dossier-enrich] HYS search failed:", error);
        hysError = error instanceof Error ? error.message : "mislukt";
      }
    }
    attempts.push({
      source: "Have Your Say",
      status: hysError && hysFetched === 0 ? "error" : hysFetched > 0 ? "ok" : "empty",
      fetched: hysFetched,
      detail: hysQueries.join(" · "),
    });
    if (hysFetched > 0) sources.push("Have Your Say");
  }

  // 7) EP related graph
  const seedIds = resolved.seedEpIdentifiers ?? [];
  if (seedIds.length > 0) {
    try {
      const graphDocs = await fetchEpRelatedGraph(seedIds);
      fetchedDocs.push(...graphDocs);
      attempts.push({
        source: "EP gerelateerde documenten",
        status: graphDocs.length > 0 ? "ok" : "empty",
        fetched: graphDocs.length,
        detail: `${seedIds.length} start-ID(s)`,
      });
      if (graphDocs.length > 0) sources.push("EP gerelateerd");
    } catch (error) {
      attempts.push({
        source: "EP gerelateerde documenten",
        status: "error",
        fetched: 0,
        detail: error instanceof Error ? error.message : "mislukt",
      });
    }
  } else {
    attempts.push({
      source: "EP gerelateerde documenten",
      status: "skipped",
      fetched: 0,
      detail: "Geen EP-document-ID’s in dossier",
    });
  }

  // 8) EP year/title scan — skip when CELEX + related EP already covered the file
  const alreadyHasEp =
    fetchedDocs.some((d) => d.source === "ep_open_data" || d.metadata?.accessMethod === "ep_open_data_enrich");
  if (celexFetched > 0 && alreadyHasEp) {
    attempts.push({
      source: "EP Open Data (jaar/titel)",
      status: "skipped",
      fetched: 0,
      detail: "Overgeslagen — CELEX + EP-gerelateerd al gevonden",
    });
  } else if (dossierTitleWords.size >= 2 || (resolved.procedureId && resolved.procedureId !== "onbekend")) {
    try {
      const epDocs = await fetchEpByProcedureOrTitle({
        procedureId: resolved.procedureId,
        titleWords: dossierTitleWords,
        committee: resolved.committee,
      });
      fetchedDocs.push(...epDocs);
      attempts.push({
        source: "EP Open Data (jaar/titel)",
        status: epDocs.length > 0 ? "ok" : "empty",
        fetched: epDocs.length,
        detail:
          resolved.procedureId && resolved.procedureId !== "onbekend"
            ? resolved.procedureId
            : [...dossierTitleWords].slice(0, 4).join(" "),
      });
      if (epDocs.length > 0) sources.push("EP Open Data");
    } catch (error) {
      console.warn("[dossier-enrich] EP lookup failed:", error);
      attempts.push({
        source: "EP Open Data (jaar/titel)",
        status: "error",
        fetched: 0,
        detail: error instanceof Error ? error.message : "mislukt",
      });
    }
  } else {
    attempts.push({
      source: "EP Open Data (jaar/titel)",
      status: "skipped",
      fetched: 0,
      detail: "Geen procedure-ID of bruikbare titel",
    });
  }

  let workingDossier = targetDossier;
  if (workingDossier) {
    const storedProc = workingDossier.procedureId;
    const storedOk =
      storedProc &&
      storedProc !== "onbekend" &&
      isPlausibleStoredProcedure(storedProc);
    const foundProc =
      (resolved.procedureId &&
      resolved.procedureId !== "onbekend" &&
      isPlausibleStoredProcedure(resolved.procedureId)
        ? resolved.procedureId
        : null) ??
      fetchedDocs.find(
        (d) =>
          d.procedureId &&
          d.procedureId !== "onbekend" &&
          isPlausibleStoredProcedure(d.procedureId),
      )?.procedureId ??
      null;
    // Prefer a plausible resolved/found id over a bogus stored one (e.g. C10→0193/2025).
    const nextProcedureId = storedOk ? storedProc : foundProc ?? storedProc;
    const nextCom =
      workingDossier.comNumber ??
      resolved.comNumber ??
      fetchedDocs.find((d) => d.comNumber)?.comNumber ??
      null;
    const nextCelex =
      workingDossier.celexNumber ??
      resolved.celexNumber ??
      (nextCom ? comNumberToCelex(nextCom) : null) ??
      fetchedDocs.find((d) => d.celexNumber)?.celexNumber ??
      null;
    const provisional = {
      ...workingDossier,
      procedureId: nextProcedureId,
      comNumber: nextCom,
      celexNumber: nextCelex,
      responsibleCommittee:
        workingDossier.responsibleCommittee ??
        (resolved.committee as LegislativeDossier["responsibleCommittee"]) ??
        null,
    };
    workingDossier = {
      ...provisional,
      procedureType: inferProcedureTypeFromDossier(provisional, [
        ...existingDocuments.filter((d) => d.dossierId === provisional.id),
        ...fetchedDocs,
      ]),
    };
  }

  const stamped = fetchedDocs.map((doc) =>
    workingDossier ? stampForDossier(doc, workingDossier) : doc,
  );

  const { accepted } = filterEuDocuments(stamped);
  const { toUpsert } = deduplicateEuDocuments(accepted, existingDocuments);

  let dossierForProcess = existingDossiers;
  if (workingDossier) {
    const urls = new Set(workingDossier.officialSourceUrls);
    if (workingDossier.procedureId && workingDossier.procedureId !== "onbekend") {
      urls.add(epProcedureUrl(workingDossier.procedureId));
    }
    for (const doc of toUpsert) {
      if (doc.sourceUrl) urls.add(doc.sourceUrl);
    }
    const patched = {
      ...workingDossier,
      officialSourceUrls: [...urls],
    };
    dossierForProcess = existingDossiers.map((d) => (d.id === patched.id ? patched : d));
    if (!existingDossiers.some((d) => d.id === patched.id)) {
      dossierForProcess = [...dossierForProcess, patched];
    }
  }

  const processed = processEuSyncDocuments(toUpsert, existingDocuments, dossierForProcess);
  const linkedForced = toUpsert.filter((d) => d.dossierId === input.dossierId).length;
  const updatedDossier =
    processed.dossiers.find((d) => d.id === input.dossierId) ?? workingDossier ?? null;

  return {
    documents: toUpsert,
    dossier: updatedDossier,
    fetched: fetchedDocs.length,
    linked: Math.max(processed.documentsLinked, linkedForced),
    sources: [...new Set(sources)],
    attempts,
    linkedFromCatalog,
  };
}
