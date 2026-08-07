import {
  celexNumbersMatch,
  comNumberFromCelex,
  comNumbersMatch,
  isPlausibleProcedureId,
  normalizeCelex,
  normalizeComNumber,
  preferProcedureId,
  procedureIdCore,
  procedureIdsMatch,
} from "@/lib/eu/identifiers";
import type { Document, DocumentSource } from "@/lib/types";

/** Higher = preferred when the same work appears in multiple EU sources. */
const SOURCE_PRIORITY: Partial<Record<DocumentSource, number>> = {
  eur_lex: 40,
  cellar: 30,
  ep_open_data: 28,
  ep_legislative_observatory: 26,
  have_your_say: 20,
  delegated_acts_register: 18,
  commission_work_programme: 16,
  official_journal: 10,
  // Proxies — keep, but never outrank primary Cellar/EUR-Lex/EP coverage.
  comitology_register: 6,
  council_register: 5,
};

function isProxySource(source: DocumentSource): boolean {
  return source === "council_register" || source === "comitology_register";
}

export function dedupKeyForDocument(document: Document): string {
  const celex = normalizeCelex(document.celexNumber);
  if (celex) return `celex:${celex.toLowerCase()}`;

  if (document.cellarUuid?.trim()) {
    return `cellar:${document.cellarUuid.trim().toLowerCase()}`;
  }
  const workUri = document.metadata?.cellarWorkUri;
  if (typeof workUri === "string" && workUri.includes("/cellar/")) {
    const uuid = workUri.split("/cellar/")[1]?.split(/[/?#]/)[0];
    if (uuid) return `cellar:${uuid.toLowerCase()}`;
  }

  const com =
    normalizeComNumber(document.comNumber) ??
    comNumberFromCelex(document.celexNumber);
  if (com) return `com:${com.toLowerCase()}`;

  const procCore = procedureIdCore(document.procedureId);
  if (procCore && isPlausibleProcedureId(document.procedureId)) {
    return `proc:${procCore}`;
  }

  if (document.source === "have_your_say") {
    return `hys:${document.externalId}`;
  }
  return `id:${document.source}:${document.externalId}`;
}

function documentQualityScore(document: Document): number {
  let score = SOURCE_PRIORITY[document.source] ?? 0;
  if (isProxySource(document.source)) score -= 4;
  if (document.celexNumber) score += 5;
  if (document.titleEn && !document.titleEn.startsWith("SIG:")) score += 2;
  if (document.titleNl) score += 1;
  if (document.comNumber) score += 2;
  if (isPlausibleProcedureId(document.procedureId)) score += 3;
  if (document.metadata?.coverageScope === "proxy") score -= 2;
  return score;
}

/** Merge sparse identifier fields from loser into winner when missing. */
export function mergeEuDocumentFields(
  preferred: Document,
  other: Document,
): Document {
  if (preferred.id === other.id) return preferred;

  const procedureId = preferProcedureId(
    preferred.procedureId,
    other.procedureId,
  );
  const celexNumber =
    preferred.celexNumber?.trim() || other.celexNumber?.trim() || null;
  const comNumber =
    preferred.comNumber?.trim() ||
    other.comNumber?.trim() ||
    comNumberFromCelex(celexNumber);
  const cellarUuid =
    preferred.cellarUuid?.trim() || other.cellarUuid?.trim() || null;
  const dossierId = preferred.dossierId ?? other.dossierId ?? null;

  return {
    ...preferred,
    procedureId: procedureId ?? preferred.procedureId,
    celexNumber: celexNumber ?? preferred.celexNumber,
    comNumber: comNumber ?? preferred.comNumber,
    cellarUuid: cellarUuid ?? preferred.cellarUuid,
    dossierId,
    titleNl: preferred.titleNl?.trim() ? preferred.titleNl : other.titleNl,
    titleEn: preferred.titleEn?.trim() ? preferred.titleEn : other.titleEn,
    metadata: {
      ...other.metadata,
      ...preferred.metadata,
      ...(other.metadata?.reliabilityNote && !preferred.metadata?.reliabilityNote
        ? { reliabilityNote: other.metadata.reliabilityNote }
        : {}),
    },
  };
}

function pickPreferred(existing: Document, incoming: Document): Document {
  const preferred =
    documentQualityScore(incoming) >= documentQualityScore(existing)
      ? incoming
      : existing;
  const other = preferred.id === incoming.id ? existing : incoming;
  return mergeEuDocumentFields(preferred, other);
}

function sameLogicalDocument(a: Document, b: Document): boolean {
  if (dedupKeyForDocument(a) === dedupKeyForDocument(b)) return true;
  if (celexNumbersMatch(a.celexNumber, b.celexNumber)) return true;
  if (comNumbersMatch(a.comNumber, b.comNumber)) return true;
  if (
    isPlausibleProcedureId(a.procedureId) &&
    isPlausibleProcedureId(b.procedureId) &&
    procedureIdsMatch(a.procedureId, b.procedureId) &&
    // Only collapse same-procedure when both are EP/procedure shells or share COM/CELEX.
    (Boolean(a.celexNumber || b.celexNumber || a.comNumber || b.comNumber) ||
      a.source === b.source)
  ) {
    return true;
  }
  return false;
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
    let current = bestByKey.get(key);

    // Secondary scan: same COM/CELEX/procedure under a different primary key.
    if (!current) {
      for (const candidate of bestByKey.values()) {
        if (sameLogicalDocument(candidate, document)) {
          current = candidate;
          break;
        }
      }
    }

    if (!current) {
      bestByKey.set(key, document);
      continue;
    }

    if (current.id !== document.id) {
      duplicates.push(document);
    }
    const merged = pickPreferred(current, document);
    // Drop stale key if merge moved the canonical key.
    const oldKey = dedupKeyForDocument(current);
    const newKey = dedupKeyForDocument(merged);
    if (oldKey !== newKey) bestByKey.delete(oldKey);
    bestByKey.set(newKey, merged);
  }

  const toUpsert: Document[] = [];
  for (const document of incoming) {
    const best =
      bestByKey.get(dedupKeyForDocument(document)) ??
      [...bestByKey.values()].find((candidate) =>
        sameLogicalDocument(candidate, document),
      );
    if (best && !toUpsert.some((item) => item.id === best.id)) {
      toUpsert.push(best);
    }
  }

  return { toUpsert, duplicates };
}
