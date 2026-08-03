/**
 * Server-side document summary resolution: prefer good source abstracts,
 * else LLM (NL/EU jargon), else heuristic extract, else unavailable.
 */

import { generateDocumentSummary } from "@/lib/assistant/llm";
import {
  UNAVAILABLE_SUMMARY_MESSAGE,
  applySummaryToDocument,
  extractHeuristicSummary,
  isGoodSourceAbstract,
  type SummarySource,
} from "@/lib/documents/summarize";
import type { Document, MonitoringArea } from "@/lib/types";

export interface ResolveDocumentSummaryResult {
  summary: string;
  source: SummarySource;
  provider: "openai" | "anthropic" | null;
  document: Document;
}

/** In-process cache so repeat opens in the same instance skip re-generation. */
const summaryCache = new Map<
  string,
  { summary: string; source: SummarySource; at: number }
>();

const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

export async function resolveDocumentSummary(
  document: Document,
  options?: { force?: boolean },
): Promise<ResolveDocumentSummaryResult> {
  const cacheKey = `${document.source}:${document.externalId || document.id}`;
  if (!options?.force) {
    const cached = summaryCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      const next = applySummaryToDocument(document, cached.summary, cached.source);
      return {
        summary: cached.summary,
        source: cached.source,
        provider: null,
        document: next,
      };
    }

    if (isGoodSourceAbstract(document)) {
      const next = applySummaryToDocument(document, document.summary, "source");
      summaryCache.set(cacheKey, {
        summary: document.summary,
        source: "source",
        at: Date.now(),
      });
      return {
        summary: document.summary,
        source: "source",
        provider: null,
        document: next,
      };
    }
  }

  const monitoringArea: MonitoringArea = document.monitoringArea ?? "NL";

  try {
    const live = await generateDocumentSummary({
      title: document.title,
      bodyText: document.bodyText,
      existingSummary: document.summary,
      monitoringArea,
      documentType: String(document.documentType),
      organisation: document.organisation,
      comNumber: document.comNumber,
      celexNumber: document.celexNumber,
      procedureId: document.procedureId,
      legislativeStage: document.legislativeStage,
      rapporteur: document.rapporteur,
      titleNl: document.titleNl,
      titleEn: document.titleEn,
    });

    if (live?.summary) {
      const next = applySummaryToDocument(document, live.summary, "ai");
      summaryCache.set(cacheKey, {
        summary: live.summary,
        source: "ai",
        at: Date.now(),
      });
      return {
        summary: live.summary,
        source: "ai",
        provider: live.provider,
        document: next,
      };
    }
  } catch (error) {
    console.error("[summarize] LLM-samenvatting mislukt, val terug op heuristiek:", error);
  }

  const heuristic = extractHeuristicSummary(document.bodyText, document.title);
  if (heuristic) {
    const next = applySummaryToDocument(document, heuristic, "heuristic");
    summaryCache.set(cacheKey, {
      summary: heuristic,
      source: "heuristic",
      at: Date.now(),
    });
    return {
      summary: heuristic,
      source: "heuristic",
      provider: null,
      document: next,
    };
  }

  const next = applySummaryToDocument(
    document,
    UNAVAILABLE_SUMMARY_MESSAGE,
    "unavailable",
  );
  summaryCache.set(cacheKey, {
    summary: UNAVAILABLE_SUMMARY_MESSAGE,
    source: "unavailable",
    at: Date.now(),
  });
  return {
    summary: UNAVAILABLE_SUMMARY_MESSAGE,
    source: "unavailable",
    provider: null,
    document: next,
  };
}
