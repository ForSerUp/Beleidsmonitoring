import type {
  Document,
  DossierDocumentLink,
  LegislativeDossier,
} from "@/lib/types";

/**
 * Dossier matching scaffold — links loose EU documents to legislative
 * dossiers with an explicit confidence score. Exact identifier matches
 * (procedure-ID, CELEX, COM-number) are trusted enough to auto-apply;
 * anything based on keyword/title overlap alone is flagged for manual
 * review (`reviewed: false`) and must never be silently treated as certain.
 *
 * v1 scope: pure, synchronous, in-memory matching against the seed/live EU
 * catalog. A follow-up admin review queue (`getPendingDossierMatches`) can
 * surface the `reviewed: false` links for a human to confirm or reject
 * before they're used to enrich a dossier's `linkedDocumentIds`.
 */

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
]);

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

export interface DossierMatchCandidate {
  dossierId: string;
  confidence: number;
  matchedBy: DossierDocumentLink["matchedBy"];
}

/** Minimum keyword-overlap score to even suggest a (low-confidence) match. */
const KEYWORD_MATCH_THRESHOLD = 0.28;

/**
 * Returns candidate dossier matches for a single document, best first.
 * Identifier matches (procedure-ID/CELEX/COM-number) are exact and scored
 * near-certain; keyword overlap is a weak signal only.
 */
export function matchDocumentToDossiers(
  document: Document,
  dossiers: LegislativeDossier[],
): DossierMatchCandidate[] {
  const candidates: DossierMatchCandidate[] = [];
  const docTitleWords = titleWords(document.title);

  for (const dossier of dossiers) {
    if (
      document.procedureId &&
      dossier.procedureId &&
      document.procedureId.toLowerCase() === dossier.procedureId.toLowerCase()
    ) {
      candidates.push({
        dossierId: dossier.id,
        confidence: 0.98,
        matchedBy: "procedure_id",
      });
      continue;
    }
    if (
      document.celexNumber &&
      dossier.celexNumber &&
      document.celexNumber.toLowerCase() === dossier.celexNumber.toLowerCase()
    ) {
      candidates.push({
        dossierId: dossier.id,
        confidence: 0.95,
        matchedBy: "celex",
      });
      continue;
    }
    if (
      document.comNumber &&
      dossier.comNumber &&
      document.comNumber.toLowerCase() === dossier.comNumber.toLowerCase()
    ) {
      candidates.push({
        dossierId: dossier.id,
        confidence: 0.9,
        matchedBy: "com_number",
      });
      continue;
    }

    for (const identifier of dossier.identifiers) {
      if (identifier.type === "celex" && document.celexNumber) {
        if (identifier.value.toLowerCase() === document.celexNumber.toLowerCase()) {
          candidates.push({
            dossierId: dossier.id,
            confidence: 0.95,
            matchedBy: "celex",
          });
          break;
        }
      }
      if (identifier.type === "com_number" && document.comNumber) {
        if (identifier.value.toLowerCase() === document.comNumber.toLowerCase()) {
          candidates.push({
            dossierId: dossier.id,
            confidence: 0.9,
            matchedBy: "com_number",
          });
          break;
        }
      }
      if (identifier.type === "procedure_id" && document.procedureId) {
        if (identifier.value.toLowerCase() === document.procedureId.toLowerCase()) {
          candidates.push({
            dossierId: dossier.id,
            confidence: 0.98,
            matchedBy: "procedure_id",
          });
          break;
        }
      }
    }

    const overlap = jaccard(docTitleWords, titleWords(dossier.title));
    if (overlap >= KEYWORD_MATCH_THRESHOLD) {
      candidates.push({
        dossierId: dossier.id,
        confidence: Math.round(overlap * 100) / 100,
        matchedBy: "keyword",
      });
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence);
}

/** Confidence at/above which a match is trusted enough to auto-apply. */
export const AUTO_APPLY_CONFIDENCE_THRESHOLD = 0.9;

/**
 * Builds `DossierDocumentLink` suggestions for every document not yet
 * linked to a dossier. High-confidence identifier matches come back
 * pre-reviewed (`reviewed: true`); everything else needs a human to confirm
 * via an admin review queue before it's treated as fact.
 */
export function suggestDossierLinks(
  documents: Document[],
  dossiers: LegislativeDossier[],
): DossierDocumentLink[] {
  const suggestions: DossierDocumentLink[] = [];

  for (const document of documents) {
    if (document.dossierId) continue; // already linked — nothing to suggest
    const [best] = matchDocumentToDossiers(document, dossiers);
    if (!best) continue;

    suggestions.push({
      id: `sugg-${document.id}-${best.dossierId}`,
      dossierId: best.dossierId,
      documentId: document.id,
      confidence: best.confidence,
      matchedBy: best.matchedBy,
      reviewed: best.confidence >= AUTO_APPLY_CONFIDENCE_THRESHOLD,
    });
  }

  return suggestions;
}

/** Suggestions still awaiting manual confirmation in the admin review queue. */
export function getPendingDossierMatches(
  documents: Document[],
  dossiers: LegislativeDossier[],
): DossierDocumentLink[] {
  return suggestDossierLinks(documents, dossiers).filter(
    (link) => !link.reviewed,
  );
}
