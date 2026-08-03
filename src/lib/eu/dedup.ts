import type { Document, DocumentSource } from "@/lib/types";

/** Higher = preferred when the same work appears in multiple EU sources. */
const SOURCE_PRIORITY: Partial<Record<DocumentSource, number>> = {
  eur_lex: 40,
  cellar: 30,
  have_your_say: 20,
  official_journal: 10,
};

export function dedupKeyForDocument(document: Document): string {
  if (document.celexNumber?.trim()) {
    return `celex:${document.celexNumber.trim().toLowerCase()}`;
  }
  if (document.cellarUuid?.trim()) {
    return `cellar:${document.cellarUuid.trim().toLowerCase()}`;
  }
  const workUri = document.metadata?.cellarWorkUri;
  if (typeof workUri === "string" && workUri.includes("/cellar/")) {
    const uuid = workUri.split("/cellar/")[1]?.split(/[/?#]/)[0];
    if (uuid) return `cellar:${uuid.toLowerCase()}`;
  }
  if (document.source === "have_your_say") {
    return `hys:${document.externalId}`;
  }
  return `id:${document.source}:${document.externalId}`;
}

function documentQualityScore(document: Document): number {
  let score = SOURCE_PRIORITY[document.source] ?? 0;
  if (document.celexNumber) score += 5;
  if (document.titleEn && !document.titleEn.startsWith("SIG:")) score += 2;
  if (document.comNumber) score += 2;
  if (document.procedureId) score += 3;
  return score;
}

function pickPreferred(existing: Document, incoming: Document): Document {
  return documentQualityScore(incoming) >= documentQualityScore(existing)
    ? incoming
    : existing;
}

/** Deduplicate an incoming batch against documents already in the catalog. */
export function deduplicateEuDocuments(
  incoming: Document[],
  existing: Document[] = [],
): {
  toUpsert: Document[];
  duplicates: Document[];
} {
  const bestByKey = new Map<string, Document>();
  const duplicates: Document[] = [];

  for (const document of existing) {
    bestByKey.set(dedupKeyForDocument(document), document);
  }

  for (const document of incoming) {
    const key = dedupKeyForDocument(document);
    const current = bestByKey.get(key);
    if (!current) {
      bestByKey.set(key, document);
      continue;
    }
    if (current.id !== document.id) {
      duplicates.push(document);
    }
    bestByKey.set(key, pickPreferred(current, document));
  }

  const toUpsert: Document[] = [];
  for (const document of incoming) {
    const best = bestByKey.get(dedupKeyForDocument(document));
    if (best && !toUpsert.some((item) => item.id === best.id)) {
      toUpsert.push(best);
    }
  }

  return { toUpsert, duplicates };
}
