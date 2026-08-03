/**
 * Document summarization helpers: quality checks, heuristic extract, and
 * orchestration around the LLM stack. Safe to import from client for the
 * quality checks; LLM generation lives in `@/lib/assistant/llm`.
 */

import type { Document, MonitoringArea } from "@/lib/types";
import { getDocumentArea } from "@/lib/eu/constants";

export type SummarySource = "source" | "ai" | "heuristic" | "unavailable";

export const SUMMARY_SOURCE_META_KEY = "summarySource";
export const SUMMARY_GENERATED_AT_META_KEY = "summaryGeneratedAt";

const METADATA_LINE =
  /^(soort|nummer|vergaderjaar|kamerstuk|document|type|creator|status|endpoint|work[_ ]?type)\b/i;
const IDENTIFIER_ONLY =
  /\b(COM\(\d{4}\)\s*\d+|CELEX[:\s]?\d|[A-Z]{1,3}\s?\d{2,5}\/\d{2,4}|procedure\s+\d{4}\/\d+)/i;
const DOT_SEPARATOR_COMPOSITE = /\s·\s/;

function normalizeComparable(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeTitleEcho(summary: string, title: string): boolean {
  const s = normalizeComparable(summary);
  const t = normalizeComparable(title);
  if (!s || !t) return false;
  if (s === t) return true;
  if (s.length <= t.length + 12 && (s.startsWith(t) || t.startsWith(s))) {
    return true;
  }
  // Short subject lines that are mostly the title (common for TK Onderwerp).
  if (s.length < 90 && (s.includes(t) || t.includes(s))) return true;
  return false;
}

function looksLikeMetadataComposite(summary: string): boolean {
  if (DOT_SEPARATOR_COMPOSITE.test(summary)) {
    const parts = summary.split(/\s·\s/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.every((p) => p.length < 80)) return true;
  }
  // Stitched "A. B. C." metadata stubs without real prose.
  const sentences = summary.split(/\.\s+/).map((s) => s.trim()).filter(Boolean);
  if (
    sentences.length >= 2 &&
    sentences.length <= 5 &&
    summary.length < 180 &&
    sentences.every((s) => s.length < 60 || METADATA_LINE.test(s) || IDENTIFIER_ONLY.test(s))
  ) {
    return true;
  }
  return false;
}

/** True when the stored summary is already a usable abstract (or a prior attempt). */
export function hasResolvedSummary(document: Document): boolean {
  const flagged = document.metadata[SUMMARY_SOURCE_META_KEY];
  if (
    flagged === "ai" ||
    flagged === "heuristic" ||
    flagged === "source" ||
    flagged === "unavailable"
  ) {
    return true;
  }
  return isGoodSourceAbstract(document);
}

/** Prefer source-provided abstracts when they look like real prose. */
export function isGoodSourceAbstract(document: Document): boolean {
  const summary = document.summary?.trim() ?? "";
  if (summary.length < 80) return false;
  if (looksLikeTitleEcho(summary, document.title)) return false;
  if (document.titleNl && looksLikeTitleEcho(summary, document.titleNl)) {
    return false;
  }
  if (document.titleEn && looksLikeTitleEcho(summary, document.titleEn)) {
    return false;
  }
  if (looksLikeMetadataComposite(summary)) return false;

  const hasSentenceBreak = /[.!?…]/.test(summary);
  const hasProseLength = summary.length >= 120;
  return hasSentenceBreak || hasProseLength;
}

export function needsSummaryGeneration(document: Document): boolean {
  return !hasResolvedSummary(document);
}

/** First substantive paragraphs from body text — never pretends to be AI. */
export function extractHeuristicSummary(
  bodyText: string,
  title: string,
  maxChars = 480,
): string | null {
  const raw = bodyText?.trim() ?? "";
  if (raw.length < 80) return null;

  const paragraphs = raw
    .split(/\n{2,}|\r\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const candidates =
    paragraphs.length > 0
      ? paragraphs
      : raw
          .split(/(?<=[.!?])\s+/)
          .map((p) => p.trim())
          .filter(Boolean);

  const substantive: string[] = [];
  for (const paragraph of candidates) {
    if (paragraph.length < 60) continue;
    if (looksLikeTitleEcho(paragraph, title)) continue;
    if (METADATA_LINE.test(paragraph)) continue;
    if (looksLikeMetadataComposite(paragraph) && paragraph.length < 140) {
      continue;
    }
    // Skip pure identifier dumps.
    if (IDENTIFIER_ONLY.test(paragraph) && paragraph.length < 100) continue;
    substantive.push(paragraph);
    if (substantive.join(" ").length >= maxChars) break;
    if (substantive.length >= 3) break;
  }

  if (substantive.length === 0) return null;

  let text = substantive.join(" ");
  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const lastBreak = Math.max(
      cut.lastIndexOf(". "),
      cut.lastIndexOf("! "),
      cut.lastIndexOf("? "),
    );
    text =
      lastBreak > maxChars * 0.5
        ? cut.slice(0, lastBreak + 1).trim()
        : `${cut.trim().replace(/\s+\S*$/, "")}…`;
  }
  return text.trim() || null;
}

export function bodyLooksSubstantive(bodyText: string, title: string): boolean {
  return extractHeuristicSummary(bodyText, title, 200) !== null;
}

export function monitoringAreaForDocument(document: Document): MonitoringArea {
  return getDocumentArea(document);
}

export function applySummaryToDocument(
  document: Document,
  summary: string,
  source: SummarySource,
): Document {
  return {
    ...document,
    summary,
    metadata: {
      ...document.metadata,
      [SUMMARY_SOURCE_META_KEY]: source,
      [SUMMARY_GENERATED_AT_META_KEY]: new Date().toISOString(),
    },
  };
}

export const UNAVAILABLE_SUMMARY_MESSAGE = "Geen samenvatting beschikbaar";
