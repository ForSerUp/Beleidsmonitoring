export const EP_OPEN_DATA_BASE = "https://data.europarl.europa.eu/api/v2";

/** Host for EP Open Data file distribution (`is_exemplified_by` relative paths). */
export const EP_OPEN_DATA_HOST = "https://data.europarl.europa.eu";

/** Bump when EP Open Data normalization changes — clears stale browser cache. */
export const EP_OPEN_DATA_ADAPTER_VERSION = 7;

export interface EpOpenDataRow {
  id?: string;
  type?: string;
  identifier?: string;
  label?: string;
  work_type?: string;
  process_id?: string;
  process_type?: string;
  document_date?: string;
  title?: Record<string, string> | string;
  title_dcterms?: Record<string, string> | string;
  title_alternative?: Record<string, string> | string;
  is_realized_by?: Array<{
    title?: Record<string, string> | string;
    title_alternative?: Record<string, string> | string;
    language?: string;
    is_embodied_by?: Array<{
      is_exemplified_by?: string;
      media_type?: string;
      format?: string;
    }>;
  }>;
  creator?: string[];
  adopts?: string[];
  epNumber?: string;
  [key: string]: unknown;
}

interface EpOpenDataResponse {
  data?: EpOpenDataRow[];
  meta?: { total?: number; offset?: number; limit?: number };
}

const EP_REFERENCE_TITLE_RE =
  /^(?:A\d{1,2}-\d{3,5}\/\d{4}|A-\d+-\d{4}-\d+|(?:[A-Z]{2,5}-(?:AD|PR|TA|RC)-\d+)|AD-PE\d+\.\d+|PE\d+\.\d+(?:v\d+)?|[EOP]-\d{1,2}-\d{4}-\d{1,6}|[EOP]-\d{1,6}\/\d{4})$/i;

/**
 * OEIL procedure refs look like `2025/0261(COD)`.
 * Do NOT treat Council interinstitutional refs (`C10-0193/2025`) as procedures —
 * a naive `\d{4}/\d+` match returns the bogus `0193/2025`.
 */
const EP_PROCEDURE_TYPED_RE = /\b((?:19|20)\d{2}\/\d{1,4}\([A-Z]{2,4}\))\b/i;
const EP_PROCEDURE_BARE_RE = /\b((?:19|20)\d{2}\/\d{1,4})\b/;

const NL_LANG_URI = /\/language\/(?:NLD|DUTCH|NL)\b/i;
const EN_LANG_URI = /\/language\/ENG\b/i;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchEpOpenData(
  path: string,
  params: Record<string, string | number | undefined>,
): Promise<EpOpenDataRow[]> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }

  const url = `${EP_OPEN_DATA_BASE}/${path}?${search.toString()}`;
  const maxAttempts = 4;
  let lastStatus = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await fetch(url, {
      headers: { Accept: "application/ld+json" },
      signal: AbortSignal.timeout(45_000),
    });
    lastStatus = response.status;

    if (response.ok) {
      const payload = (await response.json()) as EpOpenDataResponse;
      return payload.data ?? [];
    }

    // EP Open Data rate-limits aggressive multi-year/year×endpoint walks.
    if ((response.status === 429 || response.status >= 500) && attempt < maxAttempts) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const backoffMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 20_000)
        : Math.min(1_500 * 2 ** (attempt - 1), 12_000);
      await sleep(backoffMs);
      continue;
    }

    throw new Error(`EP Open Data HTTP ${response.status} (${path})`);
  }

  throw new Error(`EP Open Data HTTP ${lastStatus || 429} (${path})`);
}

/** True when a string is an EP document reference, not a human-readable title. */
export function isEpReferenceTitle(title: string | null | undefined): boolean {
  if (!title?.trim()) return true;
  return EP_REFERENCE_TITLE_RE.test(title.trim());
}

export function pickMultilingualText(
  value: Record<string, string> | string | undefined | null,
  prefer: string[] = ["nl", "NL", "en", "EN"],
): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  for (const key of prefer) {
    const text = value[key];
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  for (const text of Object.values(value)) {
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return null;
}

/** Like pickMultilingualText but never falls back to another language. */
export function pickExactLanguageText(
  value: Record<string, string> | string | undefined | null,
  languages: string[],
): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    // Bare strings have no language tag — caller decides whether to use them.
    return null;
  }
  for (const key of languages) {
    const text = value[key];
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return null;
}

function expressionTexts(row: EpOpenDataRow): string[] {
  const texts: string[] = [];
  const pushAll = (value: Record<string, string> | string | undefined | null) => {
    if (!value) return;
    if (typeof value === "string") {
      if (value.trim()) texts.push(value.trim());
      return;
    }
    for (const text of Object.values(value)) {
      if (typeof text === "string" && text.trim()) texts.push(text.trim());
    }
  };

  for (const expr of row.is_realized_by ?? []) {
    // Scan every language — COM/procedure refs often appear only in some
    // title_alternative locales (e.g. SK/EN alt), not in NL display titles.
    pushAll(expr.title_alternative);
    pushAll(expr.title);
  }
  pushAll(row.title_alternative);
  pushAll(row.title_dcterms);
  pushAll(row.title);
  return texts;
}

function epIdentifierHaystack(row: EpOpenDataRow): string {
  return [
    ...expressionTexts(row),
    typeof row.label === "string" ? row.label : null,
    typeof row.process_id === "string" ? row.process_id : null,
  ]
    .filter(Boolean)
    .join(" \n ");
}

/** Normalize EP process ids to OEIL-style `YYYY/NNNN(TYPE)`. */
export function formatEpProcedureId(
  processId: string,
  processType?: string | null,
): string {
  const trimmed = processId.trim();
  if (trimmed.includes("(")) {
    return trimmed.replace(/^(\d{4})-(\d+)/, "$1/$2");
  }
  const typeCode =
    processType?.replace(/.*\//, "").replace(/[()]/g, "").toUpperCase() || "COD";
  const withSlash = trimmed.replace(/^(\d{4})-(\d+)/, "$1/$2");
  return `${withSlash}(${typeCode})`;
}

function isPlausibleProcedureId(value: string): boolean {
  const match = value.trim().match(/^((?:19|20)\d{2})\/(\d{1,4})(?:\([A-Z]{2,4}\))?$/i);
  if (!match) return false;
  const year = Number(match[1]);
  const current = new Date().getFullYear();
  return year >= 1990 && year <= current + 2;
}

/**
 * True when `YYYY/NNNN` sits inside an OJ / legal-act citation such as
 * `(EU) 2015/2302` or `Regulation (EU) No 2018/274` — those are act numbers,
 * not OEIL procedure ids.
 */
export function isOjActCitationContext(
  text: string,
  matchIndex: number,
): boolean {
  const before = text.slice(Math.max(0, matchIndex - 40), matchIndex);
  if (
    /\((?:EU|EEG|EG|EEC|EC|Euratom|EU,\s*Euratom)(?:\s*,\s*Euratom)?\)\s*(?:No\.?|nr\.?|nummer)?\s*$/i.test(
      before,
    )
  ) {
    return true;
  }
  if (
    /\b(?:verordening|richtlijn|besluit|regulation|directive|decision|uitvoeringsverordening|gedelegeerde)\b[\s\S]{0,24}$/i.test(
      before,
    )
  ) {
    return true;
  }
  return false;
}

export interface ExtractProcedureIdOptions {
  /** When false, only typed OEIL ids (`YYYY/NNNN(COD)`) are accepted. */
  allowBare?: boolean;
}

/** Prefer typed OEIL ids (`YYYY/NNNN(COD)`) over bare `YYYY/NNNN`; reject OJ act citations. */
export function extractProcedureIdFromText(
  text: string,
  processType?: string | null,
  options?: ExtractProcedureIdOptions,
): string | null {
  const allowBare = options?.allowBare !== false;

  const typedRe = new RegExp(EP_PROCEDURE_TYPED_RE.source, "gi");
  let typedMatch: RegExpExecArray | null;
  while ((typedMatch = typedRe.exec(text)) !== null) {
    const typed = typedMatch[1];
    if (!typed || !isPlausibleProcedureId(typed)) continue;
    if (isOjActCitationContext(text, typedMatch.index)) continue;
    return typed.replace(/^(\d{4})-(\d+)/, "$1/$2");
  }

  if (!allowBare) return null;

  const bareRe = new RegExp(EP_PROCEDURE_BARE_RE.source, "g");
  let bareMatch: RegExpExecArray | null;
  while ((bareMatch = bareRe.exec(text)) !== null) {
    const bare = bareMatch[1];
    if (!bare || !isPlausibleProcedureId(bare)) continue;
    if (isOjActCitationContext(text, bareMatch.index)) continue;
    return formatEpProcedureId(bare, processType);
  }
  return null;
}

export function extractComNumberFromText(text: string): string | null {
  const match = text.match(/\bCOM\s*\(\s*(\d{4})\s*\)\s*(\d{1,4})\b/i);
  if (!match) return null;
  return `COM(${match[1]}) ${Number(match[2])}`;
}

export function extractComNumberFromEpRow(row: EpOpenDataRow): string | null {
  return extractComNumberFromText(epIdentifierHaystack(row));
}

export function extractProcedureIdFromEpRow(row: EpOpenDataRow): string | null {
  if (typeof row.process_id === "string" && row.process_id.trim()) {
    const formatted = formatEpProcedureId(row.process_id, row.process_type);
    if (isPlausibleProcedureId(formatted.replace(/-/g, "/"))) return formatted;
  }

  if (typeof row.label === "string" && /^\d{4}\/\d+\([A-Z]+\)$/i.test(row.label.trim())) {
    const label = row.label.trim();
    if (isPlausibleProcedureId(label)) return label;
  }

  return extractProcedureIdFromText(epIdentifierHaystack(row), row.process_type);
}

export function extractEpCommittee(row: EpOpenDataRow): string | null {
  const creators = row.creator;
  if (!Array.isArray(creators)) return null;
  for (const entry of creators) {
    if (typeof entry === "string" && entry.startsWith("org/")) {
      const code = entry.slice(4);
      if (code && code !== "EU_PARLIAMENT") return code;
    }
  }
  return null;
}

export function extractEpRapporteur(row: EpOpenDataRow): string | null {
  for (const text of expressionTexts(row)) {
    const match =
      text.match(/Rapporteur(?: voor aviz)?:\s*([^-\n(]+)/i) ??
      text.match(/Ponente:\s*([^-\n(]+)/i);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

/**
 * Resolve an EP Open Data `is_exemplified_by` path to an absolute URL.
 *
 * Relative paths like `distribution/doc/TA-10-2025-0177_nl.pdf` are served from
 * `data.europarl.europa.eu` — NOT `www.europarl.europa.eu` (that host 404/202s).
 */
export function resolveEpDistributionUrl(pathOrUrl: string): string | null {
  const raw = pathOrUrl.trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      // Legacy bug: absolute URLs were built on www.europarl with the relative
      // distribution path. Remap those to the Open Data host.
      if (
        /(^|\.)europarl\.europa\.eu$/i.test(parsed.hostname) &&
        !/^data\.europarl\.europa\.eu$/i.test(parsed.hostname) &&
        /\/distribution\/doc\//i.test(parsed.pathname)
      ) {
        return `${EP_OPEN_DATA_HOST}${parsed.pathname}${parsed.search}`;
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  const path = raw.replace(/^\//, "");
  if (!path.toLowerCase().startsWith("distribution/")) {
    // Unknown relative shape — do not invent www.europarl / doceo guesses.
    return null;
  }
  return `${EP_OPEN_DATA_HOST}/${path}`;
}

/**
 * EP Open Data serves reliable files under `distribution/doc/…`.
 * Older `distribution/reds_*` paths currently 500 on data.europarl — skip them.
 */
export function isReliableEpDistributionPath(pathOrUrl: string): boolean {
  const raw = pathOrUrl.trim();
  if (!raw) return false;
  try {
    const pathname = /^https?:\/\//i.test(raw)
      ? new URL(raw).pathname
      : `/${raw.replace(/^\//, "")}`;
    if (/\/distribution\/doc\//i.test(pathname)) return true;
    if (/\/distribution\/reds_/i.test(pathname)) return false;
    // Unknown distribution shapes — only accept absolute data.europarl URLs.
    return (
      /^https?:\/\//i.test(raw) &&
      /^data\.europarl\.europa\.eu$/i.test(new URL(raw).hostname)
    );
  } catch {
    return false;
  }
}

export interface EpAttachmentUrls {
  pdfUrl: string | null;
  docxUrl: string | null;
  htmlUrl: string | null;
}

function languageRank(language: string | undefined): number {
  if (!language) return 50;
  if (NL_LANG_URI.test(language)) return 0;
  if (EN_LANG_URI.test(language)) return 1;
  return 25;
}

function extensionOf(path: string): string {
  const clean = path.split("?")[0] ?? path;
  const match = clean.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? "";
}

/**
 * Prefer NL/EN files under `distribution/doc/` (PDF / DOCX / HTML).
 * Never invent doceo URLs — those often 202 and blank the iframe.
 */
export function extractEpAttachmentUrls(row: EpOpenDataRow): EpAttachmentUrls {
  type Candidate = { url: string; ext: string; langRank: number; path: string };
  const candidates: Candidate[] = [];

  for (const expr of row.is_realized_by ?? []) {
    const langRank = languageRank(
      typeof expr.language === "string" ? expr.language : undefined,
    );
    for (const body of expr.is_embodied_by ?? []) {
      const path = body.is_exemplified_by;
      if (typeof path !== "string" || !path.trim()) continue;
      if (!isReliableEpDistributionPath(path)) continue;
      const ext = extensionOf(path);
      if (ext !== "pdf" && ext !== "docx" && ext !== "doc" && ext !== "html") {
        continue;
      }
      const resolved = resolveEpDistributionUrl(path);
      if (!resolved || !isReliableEpDistributionPath(resolved)) continue;
      candidates.push({ url: resolved, ext, langRank, path });
    }
  }

  const pick = (exts: string[]): string | null => {
    const matches = candidates
      .filter((c) => exts.includes(c.ext))
      .sort((a, b) => a.langRank - b.langRank || a.path.length - b.path.length);
    return matches[0]?.url ?? null;
  };

  return {
    pdfUrl: pick(["pdf"]),
    docxUrl: pick(["docx", "doc"]),
    htmlUrl: pick(["html"]),
  };
}

export function extractEpPdfUrl(row: EpOpenDataRow): string | null {
  return extractEpAttachmentUrls(row).pdfUrl;
}

export function extractEpDocxUrl(row: EpOpenDataRow): string | null {
  return extractEpAttachmentUrls(row).docxUrl;
}

export function extractEpHtmlUrl(row: EpOpenDataRow): string | null {
  return extractEpAttachmentUrls(row).htmlUrl;
}

export interface EpResolvedTitles {
  title: string;
  titleNl: string | null;
  titleEn: string | null;
}

/** Resolve display titles from a detail row — NL preferred, never reference-only codes. */
export function epTitlesFromRow(row: EpOpenDataRow): EpResolvedTitles {
  // Exact NL/EN only for typed fields — avoid labeling Polish (etc.) as titleNl.
  const titleNl =
    pickExactLanguageText(row.title_dcterms, ["nl", "NL"]) ??
    pickExactLanguageText(row.title, ["nl", "NL"]) ??
    pickExactLanguageText(
      row.is_realized_by?.find(
        (e) => typeof e.language === "string" && NL_LANG_URI.test(e.language),
      )?.title,
      ["nl", "NL"],
    ) ??
    pickMultilingualText(
      row.is_realized_by?.find(
        (e) => typeof e.language === "string" && NL_LANG_URI.test(e.language),
      )?.title,
      ["nl", "NL"],
    );

  const titleEn =
    pickExactLanguageText(row.title_dcterms, ["en", "EN"]) ??
    pickExactLanguageText(row.title, ["en", "EN"]) ??
    pickExactLanguageText(
      row.is_realized_by?.find(
        (e) => typeof e.language === "string" && EN_LANG_URI.test(e.language),
      )?.title,
      ["en", "EN"],
    ) ??
    pickMultilingualText(
      row.is_realized_by?.find(
        (e) => typeof e.language === "string" && EN_LANG_URI.test(e.language),
      )?.title,
      ["en", "EN"],
    ) ??
    pickExactLanguageText(row.is_realized_by?.[0]?.title, ["en", "EN"]);

  const anyTitle =
    titleNl ??
    titleEn ??
    pickMultilingualText(row.title_dcterms, ["nl", "NL", "en", "EN"]) ??
    pickMultilingualText(row.title, ["nl", "NL", "en", "EN"]);

  const primary = titleNl ?? titleEn ?? anyTitle;

  if (primary && !isEpReferenceTitle(primary)) {
    return {
      title: primary,
      titleNl,
      titleEn: titleEn ?? null,
    };
  }

  const labelFallback =
    typeof row.label === "string" && !isEpReferenceTitle(row.label)
      ? row.label.trim()
      : null;

  if (labelFallback) {
    return { title: labelFallback, titleNl: titleNl ?? null, titleEn: titleEn ?? null };
  }

  const identifier = row.identifier ?? row.id ?? "EP-document";
  const docTypeLabel = mapEpWorkTypeToHumanLabel(row.work_type);
  return {
    title: docTypeLabel ? `${docTypeLabel} (${identifier})` : identifier,
    titleNl: titleNl,
    titleEn: titleEn,
  };
}

function mapEpWorkTypeToHumanLabel(workType: string | undefined): string | null {
  const code = workType?.split("/").pop()?.toUpperCase() ?? "";
  if (code.includes("QUESTION_WRITTEN") || code === "QUESTION_WRITTEN") {
    return "Schriftelijke vraag";
  }
  if (code.includes("QUESTION_ORAL") || code === "QUESTION_ORAL") {
    return "Mondelinge vraag";
  }
  if (code.includes("QUESTION")) return "Parlementaire vraag";
  if (code.includes("REPORT")) return "EP-verslag";
  if (code.includes("OPINION")) return "EP-advies";
  if (code.includes("AMENDMENT")) return "EP-amendementen";
  if (code.includes("RESOLUTION") || code.includes("LEGISLATIVE")) return "EP-resolutie";
  if (code.includes("VOTE") || code.includes("ROLL")) return "EP-stemming";
  return null;
}

/** Legacy list-row title helper — kept for backwards compatibility in tests. */
export function epTitleFromRow(row: EpOpenDataRow): string {
  return epTitlesFromRow(row).title;
}

export async function fetchEpDocumentDetail(
  identifier: string,
): Promise<EpOpenDataRow | null> {
  if (!identifier.trim()) return null;
  // Prefer public register identifiers (CONT-PR-784237), not doceo labels (PR-PE784.237).
  const candidates = [
    identifier.replace(/^eli\/dl\/doc\//i, ""),
    identifier,
  ];
  for (const candidate of candidates) {
    try {
      const url = `${EP_OPEN_DATA_BASE}/documents/${encodeURIComponent(candidate)}`;
      const response = await fetch(url, {
        headers: { Accept: "application/ld+json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) continue;
      const payload = (await response.json()) as EpOpenDataResponse;
      const row = payload.data?.[0] ?? null;
      if (row) return row;
    } catch {
      // try next candidate
    }
  }
  return null;
}

/** Related EP work identifiers from adopts / amendment-of links (no invented refs). */
export function extractRelatedEpIdentifiers(row: EpOpenDataRow): string[] {
  const ids = new Set<string>();
  const push = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return;
    const bare = value.replace(/^eli\/dl\/doc\//i, "").trim();
    if (bare) ids.add(bare);
  };
  const adopts = row.adopts;
  if (Array.isArray(adopts)) {
    for (const entry of adopts) push(entry);
  }
  push(row.foresees_change_of);
  push(row.is_about);
  return [...ids];
}

/**
 * Map EP process_type code (COD, INI, CNS, APP, BUD, DEC, DEA, NLE, …)
 * onto our ProcedureType. Defaults stay conservative.
 */
export function mapEpProcessTypeToProcedureType(
  processType: string | null | undefined,
  procedureId?: string | null,
):
  | "ordinary_legislative_procedure"
  | "consultation_procedure"
  | "consent_procedure"
  | "non_legislative_procedure"
  | "budgetary_procedure"
  | "delegated_act"
  | "implementing_act" {
  const fromId = procedureId?.match(/\(([A-Z]+)\)\s*$/i)?.[1]?.toUpperCase();
  const code = (
    processType?.replace(/.*\//, "").replace(/[()]/g, "") ||
    fromId ||
    ""
  ).toUpperCase();

  switch (code) {
    case "COD":
      return "ordinary_legislative_procedure";
    case "CNS":
    case "SYN":
      return "consultation_procedure";
    case "APP":
    case "AVC":
    case "ASS":
      return "consent_procedure";
    case "INI":
    case "INL":
    case "NLE":
    case "ACI":
    case "RPS":
    case "RSO":
      return "non_legislative_procedure";
    case "BUD":
    case "DEC":
    case "GBD":
      return "budgetary_procedure";
    case "DEA":
      return "delegated_act";
    case "IMP":
    case "NLE_IMP":
      return "implementing_act";
    default:
      return "ordinary_legislative_procedure";
  }
}

export async function enrichEpOpenDataRow(
  row: EpOpenDataRow,
  options?: { forceDetail?: boolean },
): Promise<EpOpenDataRow> {
  const identifier = row.identifier ?? row.id;
  if (!identifier) return row;

  const hasProcess = typeof row.process_id === "string" && row.process_id.trim().length > 0;
  const listTitle = epTitlesFromRow(row).title;
  const titleLooksComplete =
    !isEpReferenceTitle(listTitle) && !isEpReferenceTitle(row.label);
  const attachments = extractEpAttachmentUrls(row);
  const hasReliableAttachment = Boolean(
    attachments.pdfUrl || attachments.docxUrl || attachments.htmlUrl,
  );

  // Always pull detail when process/title/attachments are incomplete — list
  // rows omit procedure metadata and `distribution/doc` file manifests.
  if (
    !options?.forceDetail &&
    hasProcess &&
    titleLooksComplete &&
    hasReliableAttachment
  ) {
    return row;
  }

  const detail = await fetchEpDocumentDetail(String(identifier));
  if (!detail) return row;

  return {
    ...row,
    ...detail,
    identifier: row.identifier ?? detail.identifier ?? identifier,
    label: detail.label ?? row.label,
    process_id: detail.process_id ?? row.process_id,
    process_type: detail.process_type ?? row.process_type,
    is_realized_by: detail.is_realized_by ?? row.is_realized_by,
  };
}

export async function enrichEpOpenDataRows(
  rows: EpOpenDataRow[],
  concurrency = 6,
): Promise<EpOpenDataRow[]> {
  const enriched: EpOpenDataRow[] = [];
  for (let i = 0; i < rows.length; i += concurrency) {
    const batch = rows.slice(i, i + concurrency);
    enriched.push(...(await Promise.all(batch.map((row) => enrichEpOpenDataRow(row)))));
  }
  return enriched;
}

/**
 * Human-facing EP document page on the Open Data portal (SPA; works in browser).
 * Prefer this over invented doceo HTML URLs — doceo often 202s for API identifiers
 * and was previously built from display labels like `T10-0177/2025` (broken).
 */
export function epDocumentUrl(identifier: string): string {
  const id = identifier.trim().replace(/^eli\/dl\/doc\//i, "");
  return `${EP_OPEN_DATA_HOST}/en/dossiers/document/${encodeURIComponent(id)}`;
}

export function epProcedureUrl(label: string, processType?: string | null): string {
  // EP Open Data process_id uses hyphens (`2026-2080`); OEIL requires slashes
  // (`2026/2080(DEC)`). Always normalize — including when parentheses are already present.
  const ref = formatEpProcedureId(label, processType);
  return `https://oeil.secure.europarl.europa.eu/oeil/en/procedure-file?reference=${encodeURIComponent(ref)}`;
}

/** True when an OEIL URL uses a hyphenated procedure reference (404s on OEIL). */
export function isBrokenEpOeilHyphenUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!/oeil(?:\.secure)?\.europarl\.europa\.eu$/i.test(parsed.hostname)) {
      return false;
    }
    const ref = parsed.searchParams.get("reference");
    return Boolean(ref && /^\d{4}-\d+/i.test(ref.trim()));
  } catch {
    return false;
  }
}

/** Prefer OEIL when a procedure id is known; otherwise the Open Data document page. */
export function epSourceUrlForDocument(options: {
  identifier: string;
  procedureId?: string | null;
}): string {
  const procedureId = options.procedureId?.trim();
  if (procedureId) return epProcedureUrl(procedureId);
  return epDocumentUrl(options.identifier);
}

/** True when a stored EP URL uses the known-broken www.europarl/distribution host. */
export function isBrokenEpDistributionUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      /(^|\.)europarl\.europa\.eu$/i.test(parsed.hostname) &&
      !/^data\.europarl\.europa\.eu$/i.test(parsed.hostname) &&
      /\/distribution\/doc\//i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/** True when a stored source URL is an invented doceo link (often 202/404). */
export function isBrokenEpDoceoUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      /(^|\.)europarl\.europa\.eu$/i.test(parsed.hostname) &&
      /\/doceo\/document\//i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/** True when a stored OEIL URL uses the retired ficheprocedure.do popup. */
export function isBrokenEpOeilPopupUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      /oeil\.secure\.europarl\.europa\.eu$/i.test(parsed.hostname) &&
      /ficheprocedure\.do$/i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Fix stored EP source URLs on read (like TK remap) so existing catalog rows
 * work without a full re-sync.
 */
export function resolveEpSourceUrl(input: {
  sourceUrl: string;
  externalId: string;
  procedureId?: string | null;
  metadata?: Record<string, unknown> | null;
}): string {
  const metadata = input.metadata ?? {};
  const rawProcedureId =
    input.procedureId?.trim() ||
    (typeof metadata.epProcedureId === "string" ? metadata.epProcedureId.trim() : null) ||
    null;
  const procedureId = rawProcedureId
    ? formatEpProcedureId(
        rawProcedureId,
        typeof metadata.processType === "string" ? metadata.processType : null,
      )
    : null;

  if (isBrokenEpDistributionUrl(input.sourceUrl)) {
    const remapped = resolveEpDistributionUrl(input.sourceUrl);
    if (remapped) return remapped;
  }

  if (isBrokenEpOeilPopupUrl(input.sourceUrl) || isBrokenEpOeilHyphenUrl(input.sourceUrl)) {
    try {
      const ref = new URL(input.sourceUrl).searchParams.get("reference");
      if (ref) return epProcedureUrl(ref);
    } catch {
      /* fall through */
    }
    if (procedureId) return epProcedureUrl(procedureId);
  }

  // Prefer the document's procedure id when an OEIL link points at a different ref.
  if (procedureId) {
    try {
      const parsed = new URL(input.sourceUrl);
      if (
        /oeil(?:\.secure)?\.europarl\.europa\.eu$/i.test(parsed.hostname) &&
        (/procedure-file/i.test(parsed.pathname) || /ficheprocedure\.do$/i.test(parsed.pathname))
      ) {
        const ref = parsed.searchParams.get("reference");
        if (ref) {
          const normalizedRef = formatEpProcedureId(ref);
          if (normalizedRef.toLowerCase() !== procedureId.toLowerCase()) {
            return epProcedureUrl(procedureId);
          }
          if (ref !== normalizedRef) {
            return epProcedureUrl(normalizedRef);
          }
        }
      }
    } catch {
      /* fall through */
    }
  }

  if (isBrokenEpDoceoUrl(input.sourceUrl)) {
    return epSourceUrlForDocument({
      identifier: input.externalId,
      procedureId,
    });
  }

  return input.sourceUrl;
}

/**
 * Fix stored EP attachment URLs on read.
 * - Remap www.europarl/distribution → data.europarl
 * - Drop invented doceo PDFs and broken reds_* distribution paths
 */
export function resolveEpAttachmentUrl(
  url: string | null | undefined,
): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (isBrokenEpDoceoUrl(trimmed)) return null;

  if (isBrokenEpDistributionUrl(trimmed) || /\/distribution\//i.test(trimmed)) {
    const remapped = resolveEpDistributionUrl(trimmed);
    if (!remapped || !isReliableEpDistributionPath(remapped)) return null;
    return remapped;
  }

  if (!isReliableEpDistributionPath(trimmed) && /\/distribution\/reds_/i.test(trimmed)) {
    return null;
  }

  return trimmed;
}

/** Remap/drop stored EP pdfUrl values (alias of resolveEpAttachmentUrl). */
export function resolveEpPdfUrl(
  pdfUrl: string | null | undefined,
): string | null {
  return resolveEpAttachmentUrl(pdfUrl);
}

export function mapEpWorkTypeToDocumentType(workType: string | undefined): string {
  const code = workType?.split("/").pop()?.toUpperCase() ?? "";
  if (code.includes("QUESTION_WRITTEN")) return "written_question";
  if (code.includes("QUESTION_ORAL")) return "oral_question";
  if (code.includes("QUESTION")) return "written_question";
  if (code.includes("DRAFT") && code.includes("REPORT")) return "draft_report";
  if (code.includes("REPORT")) return "committee_report";
  if (code.includes("OPINION")) return "opinion";
  if (code.includes("AMENDMENT")) return "amendment";
  if (code.includes("RESOLUTION") || code.includes("LEGISLATIVE")) {
    return "legislative_resolution";
  }
  if (code.includes("VOTE") || code.includes("ROLL")) return "roll_call_vote";
  return "draft_report";
}

export function isEpParliamentaryQuestionWorkType(
  workType: string | undefined,
): boolean {
  const code = workType?.split("/").pop()?.toUpperCase() ?? "";
  return code.includes("QUESTION");
}
