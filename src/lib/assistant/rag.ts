import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { searchDocuments } from "@/lib/search/search-service";
import type { Document, SearchResult } from "@/lib/types";

/**
 * Retrieval step of the RAG pipeline: reuses the existing scoring engine to
 * find the most relevant documents in `pool` for a free-form question, with
 * a graceful fallback to the most recent documents when nothing scores.
 */
export function retrieveRelevantDocuments(
  query: string,
  pool: Document[],
  topK = 5,
): SearchResult[] {
  const trimmed = query.trim();

  if (trimmed) {
    const response = searchDocuments(
      pool,
      trimmed,
      { minimumContextScore: 0 },
      "context_score",
    );
    if (response.results.length > 0) {
      return response.results.slice(0, topK);
    }
  }

  return searchDocuments(pool, "", {}, "newest").results.slice(0, topK);
}

export function formatDocForContext(doc: Document, index: number): string {
  const published = format(parseISO(doc.publishedAt), "d MMM yyyy", {
    locale: nl,
  });
  return `[${index + 1}] ${doc.title} — ${doc.organisation} (${doc.documentType}, ${published})\n${doc.summary}`;
}

/** High-quality answer built purely from retrieved documents, no LLM call. */
export function buildSimulatedAnswer(
  question: string,
  results: SearchResult[],
): string {
  if (results.length === 0) {
    return "Ik vond geen passende documenten in de catalogus voor deze vraag. Probeer een andere formulering, verbreed de periode of pas de context aan.";
  }

  const intro =
    results.length === 1
      ? "Op basis van het volgende document uit de catalogus:"
      : `Op basis van ${results.length} relevante documenten uit de catalogus:`;

  const lines = results.map((result, index) => {
    const published = format(parseISO(result.document.publishedAt), "d MMM yyyy", {
      locale: nl,
    });
    return `${index + 1}. **${result.document.title}** — ${result.document.organisation}, ${result.document.documentType} (${published})\n   ${result.document.summary}`;
  });

  return [
    intro,
    "",
    ...lines,
    "",
    "Dit antwoord is lokaal samengesteld uit de bovenstaande brondocumenten (geen extern AI-model). " +
      "Voeg OPENAI_API_KEY of ANTHROPIC_API_KEY toe aan de omgevingsvariabelen voor AI-gegenereerde antwoorden.",
  ].join("\n");
}
