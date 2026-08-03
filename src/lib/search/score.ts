import type {
  Document,
  EuropeanInstitution,
  EuPolicyArea,
  Organisation,
  ParsedQuery,
  Topic,
} from "@/lib/types";
import { parseQuery } from "./parse-query";

export interface ScoreOptions {
  organisations?: (Organisation | EuropeanInstitution)[];
  topics?: (Topic | EuPolicyArea)[];
}

export interface ScoreResult {
  score: number;
  matchedTerms: string[];
  explanation: string;
  snippet: string;
  highlightedSnippet: string;
}

// Weights are calibrated so a single relevant hit clears DEFAULT_CONTEXT_SCORE (15).
const TITLE_TERM = 35;
const TITLE_PHRASE = 45;
const SUMMARY_TERM = 22;
const SUMMARY_PHRASE = 30;
const BODY_TERM = 15;
const BODY_PHRASE = 20;
const WILDCARD_TITLE = 28;
const WILDCARD_SUMMARY = 18;
const WILDCARD_BODY = 15;
const DISTINCT_TERM_BONUS = 8;
const ORG_BONUS = 10;
const TOPIC_BONUS = 10;
const IDENTIFIER_EXACT_BONUS = 60;
const METADATA_TERM = 18;

function includesCI(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function wildcardMatches(text: string, prefix: string): boolean {
  const lower = text.toLowerCase();
  const p = prefix.toLowerCase();
  // Match word starting with prefix
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(p)}[\\p{L}\\p{N}]*`, "iu");
  return re.test(lower);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightText(text: string, terms: string[]): string {
  if (!text || terms.length === 0) return text;
  const unique = [...new Set(terms.filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  let result = text;
  for (const term of unique) {
    const re = new RegExp(`(${escapeRegExp(term)})`, "gi");
    result = result.replace(re, "<mark>$1</mark>");
  }
  return result;
}

function buildSnippet(doc: Document, matchedTerms: string[]): {
  snippet: string;
  highlightedSnippet: string;
} {
  const source = doc.summary || doc.bodyText.slice(0, 280);
  const lower = source.toLowerCase();
  let start = 0;
  for (const term of matchedTerms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx >= 0) {
      start = Math.max(0, idx - 60);
      break;
    }
  }
  const slice = source.slice(start, start + 220).trim();
  const snippet =
    (start > 0 ? "…" : "") +
    slice +
    (start + 220 < source.length ? "…" : "");
  return {
    snippet,
    highlightedSnippet: highlightText(snippet, matchedTerms),
  };
}

/**
 * Score a document 0–100 against a parsed query.
 * Returns null when a negative term is found (exclude).
 */
export function scoreDocument(
  document: Document,
  query: string | ParsedQuery,
  options: ScoreOptions = {},
): ScoreResult | null {
  const parsed = typeof query === "string" ? parseQuery(query) : query;
  const title = document.title;
  const summary = document.summary;
  const body = document.bodyText;
  // EU documents carry extra identifying/searchable metadata (titles in
  // other languages, procedure/committee/rapporteur, identifiers). Fold it
  // into the general text pool so a plain term search also matches there;
  // exact identifier hits get a large dedicated bonus below.
  const metadataFields = [
    document.titleNl,
    document.titleEn,
    document.procedureId,
    document.comNumber,
    document.celexNumber,
    document.swdNumber,
    document.epDocumentNumber,
    document.councilDocumentNumber,
    document.actId,
    document.committee,
    document.rapporteur,
  ].filter((value): value is string => Boolean(value));
  const metadataText = metadataFields.join(" ");
  const allText = `${title} ${summary} ${body} ${metadataText}`;
  const identifiers = [
    document.procedureId,
    document.comNumber,
    document.celexNumber,
    document.swdNumber,
    document.cellarUuid,
    document.epDocumentNumber,
    document.councilDocumentNumber,
    document.actId,
  ].filter((value): value is string => Boolean(value));

  for (const neg of parsed.negatives) {
    if (includesCI(allText, neg)) {
      return null;
    }
  }

  const hasIntent = parsed.groups.length > 0;

  if (!hasIntent) {
    const { snippet, highlightedSnippet } = buildSnippet(document, []);
    return {
      score: 50,
      matchedTerms: [],
      explanation: "Geen zoektermen opgegeven; document valt binnen de filters.",
      snippet,
      highlightedSnippet,
    };
  }

  let score = 0;
  const matchedTerms: string[] = [];
  const reasons: string[] = [];

  // Every group must contribute at least one match (AND across groups);
  // alternatives inside a group are OR'd — any one hit is enough.
  for (const group of parsed.groups) {
    let groupMatched = false;

    for (const phrase of group.phrases) {
      const exactId = identifiers.find(
        (id) => id.toLowerCase() === phrase.toLowerCase(),
      );
      if (exactId) {
        score += IDENTIFIER_EXACT_BONUS;
        matchedTerms.push(phrase);
        reasons.push(`Exacte identifier-match: "${exactId}"`);
        groupMatched = true;
      } else if (includesCI(title, phrase)) {
        score += TITLE_PHRASE;
        matchedTerms.push(phrase);
        reasons.push(`Exacte frase in titel: "${phrase}"`);
        groupMatched = true;
      } else if (includesCI(summary, phrase)) {
        score += SUMMARY_PHRASE;
        matchedTerms.push(phrase);
        reasons.push(`Exacte frase in samenvatting: "${phrase}"`);
        groupMatched = true;
      } else if (includesCI(body, phrase)) {
        score += BODY_PHRASE;
        matchedTerms.push(phrase);
        reasons.push(`Exacte frase in tekst: "${phrase}"`);
        groupMatched = true;
      } else if (includesCI(metadataText, phrase)) {
        score += METADATA_TERM;
        matchedTerms.push(phrase);
        reasons.push(`Match in metadata (titel/rapporteur/commissie): "${phrase}"`);
        groupMatched = true;
      }
    }

    for (const term of group.terms) {
      const exactId = identifiers.find(
        (id) => id.toLowerCase() === term.toLowerCase(),
      );
      if (exactId) {
        score += IDENTIFIER_EXACT_BONUS;
        matchedTerms.push(term);
        reasons.push(`Exacte identifier-match: "${exactId}"`);
        groupMatched = true;
      } else if (includesCI(title, term)) {
        score += TITLE_TERM;
        matchedTerms.push(term);
        reasons.push(`Term in titel: ${term}`);
        groupMatched = true;
      } else if (includesCI(summary, term)) {
        score += SUMMARY_TERM;
        matchedTerms.push(term);
        reasons.push(`Term in samenvatting: ${term}`);
        groupMatched = true;
      } else if (includesCI(body, term)) {
        score += BODY_TERM;
        matchedTerms.push(term);
        reasons.push(`Term in tekst: ${term}`);
        groupMatched = true;
      } else if (includesCI(metadataText, term)) {
        score += METADATA_TERM;
        matchedTerms.push(term);
        reasons.push(`Match in metadata: ${term}`);
        groupMatched = true;
      }
    }

    for (const prefix of group.wildcards) {
      if (wildcardMatches(title, prefix)) {
        score += WILDCARD_TITLE;
        matchedTerms.push(`${prefix}*`);
        reasons.push(`Wildcard in titel: ${prefix}*`);
        groupMatched = true;
      } else if (wildcardMatches(summary, prefix)) {
        score += WILDCARD_SUMMARY;
        matchedTerms.push(`${prefix}*`);
        reasons.push(`Wildcard in samenvatting: ${prefix}*`);
        groupMatched = true;
      } else if (wildcardMatches(body, prefix)) {
        score += WILDCARD_BODY;
        matchedTerms.push(`${prefix}*`);
        reasons.push(`Wildcard in tekst: ${prefix}*`);
        groupMatched = true;
      }
    }

    if (!groupMatched) {
      // AND requirement failed: this group had no match anywhere.
      return null;
    }
  }

  if (matchedTerms.length === 0) {
    return null;
  }

  const distinct = new Set(matchedTerms.map((t) => t.toLowerCase()));
  if (distinct.size >= 2) {
    score += Math.min(24, (distinct.size - 1) * DISTINCT_TERM_BONUS);
    reasons.push(`Bonus voor ${distinct.size} verschillende termen`);
  }

  if (
    options.organisations &&
    options.organisations.length > 0 &&
    options.organisations.includes(document.organisation)
  ) {
    score += ORG_BONUS;
    reasons.push(`Organisatie-match: ${document.organisation}`);
  }

  if (options.topics && options.topics.length > 0) {
    const topicHit = document.topics.some((t) => options.topics!.includes(t));
    if (topicHit) {
      score += TOPIC_BONUS;
      reasons.push("Onderwerp-match met geselecteerde filters");
    }
  }

  const capped = Math.min(100, Math.round(score));
  const uniqueMatched = [...distinct];
  const { snippet, highlightedSnippet } = buildSnippet(document, uniqueMatched);

  return {
    score: capped,
    matchedTerms: uniqueMatched,
    explanation: reasons.slice(0, 4).join(". ") + ".",
    snippet,
    highlightedSnippet,
  };
}
