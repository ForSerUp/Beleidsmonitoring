/**
 * NL identifier cross-walk — extract and link, do not aggressively merge.
 *
 * Same Kamerstuk / OEP-id can appear in Tweede Kamer, KOOP OEP, EK-derived
 * and Rijk-derived feeds. Prefer linking via shared identifiers; keep
 * per-source primary keys (source + externalId) intact.
 */

import type { Document, DocumentSource } from "@/lib/types";

export type NlIdType =
  | "oep_id"
  | "kamerstuk"
  | "dossier"
  | "bwb_id"
  | "cvdr_id"
  | "wgk_id"
  | "ic_slug"
  | "tk_guid"
  | "tk_nummer";

export type NlIdentifier = {
  idType: NlIdType;
  idValue: string;
};

/** Prefer TK for process metadata; KOOP for authentic publication PDF. */
export const NL_SOURCE_CANONICAL_PRIORITY: Partial<Record<DocumentSource, number>> = {
  tweede_kamer: 100,
  officiele_bekendmakingen: 90,
  bwb: 85,
  eerste_kamer: 70,
  rijksoverheid: 60,
  wetgevingskalender: 50,
  cvdr: 50,
  internetconsultatie: 40,
  open_raadsinformatie: 30,
  demo: 0,
};

const OEP_ID_RE =
  /^(stb|stcrt|trb|gmb|bgr|prb|wsb|kt|kst|h-tk|h-ek|kv-tk|kv-ek|ah-tk|ah-ek|blg)-\d{4,5}-[\w.-]+$/i;
const KST_RE = /^kst-(\d{4,5})-([\w.]+)(?:-([\w.]+))?$/i;
const BWB_RE = /^BWB[RV]?\d{4,}/i;
const CVDR_RE = /^CVDR\d+/i;

/**
 * Parse structured NL identifiers from an external id, title, URL or metadata.
 */
export function extractNlIdentifiers(input: {
  externalId?: string | null;
  title?: string | null;
  sourceUrl?: string | null;
  source?: DocumentSource | string | null;
  metadata?: Record<string, string | number | boolean | null> | null;
}): NlIdentifier[] {
  const found = new Map<string, NlIdentifier>();
  const add = (idType: NlIdType, raw: string | null | undefined) => {
    const idValue = raw?.trim();
    if (!idValue) return;
    const key = `${idType}:${idValue.toLowerCase()}`;
    if (!found.has(key)) found.set(key, { idType, idValue });
  };

  const candidates = [
    input.externalId,
    typeof input.metadata?.identifier === "string"
      ? input.metadata.identifier
      : null,
    typeof input.metadata?.nummer === "string" ? input.metadata.nummer : null,
    typeof input.metadata?.oepId === "string" ? input.metadata.oepId : null,
  ].filter(Boolean) as string[];

  // Strip connection prefix used by WGK (`wgk:…` / `eur:…`).
  for (const raw of candidates) {
    const id = raw.includes(":") ? (raw.split(":").pop() ?? raw) : raw;

    if (OEP_ID_RE.test(id)) {
      add("oep_id", id);
      const kst = id.match(KST_RE);
      if (kst) {
        add("kamerstuk", id);
        add("dossier", kst[1]);
      }
    } else if (BWB_RE.test(id)) {
      add("bwb_id", id);
    } else if (CVDR_RE.test(id)) {
      add("cvdr_id", id);
    } else if (input.source === "wetgevingskalender") {
      add("wgk_id", id);
    } else if (input.source === "internetconsultatie") {
      add("ic_slug", id);
    } else if (input.source === "tweede_kamer") {
      add("tk_guid", id);
    }
  }

  if (typeof input.metadata?.nummer === "string") {
    add("tk_nummer", input.metadata.nummer);
  }
  if (typeof input.metadata?.zaakNummer === "string") {
    add("dossier", String(input.metadata.zaakNummer));
  }

  // OEP ids often appear in preferred URLs: …/kst-36600-V.html
  if (input.sourceUrl) {
    try {
      const path = new URL(input.sourceUrl).pathname;
      const leaf = path.split("/").filter(Boolean).pop()?.replace(/\.html?$/i, "");
      if (leaf && OEP_ID_RE.test(leaf)) {
        add("oep_id", leaf);
        const kst = leaf.match(KST_RE);
        if (kst) {
          add("kamerstuk", leaf);
          add("dossier", kst[1]);
        }
      }
    } catch {
      /* ignore invalid URLs */
    }
  }

  // Title patterns: "Kamerstuk 36600-V" / "kst-36600-V"
  if (input.title) {
    const kstInTitle = input.title.match(/\b(kst-\d{4,5}-\d+(?:-[\w.]+)?)\b/i);
    if (kstInTitle?.[1]) {
      add("oep_id", kstInTitle[1]);
      add("kamerstuk", kstInTitle[1]);
      const parts = kstInTitle[1].match(KST_RE);
      if (parts) add("dossier", parts[1]);
    }
    const dossierOnly = input.title.match(/\bKamerstuk\s+(\d{4,5})(?:[-–]\s*([\w.]+))?\b/i);
    if (dossierOnly?.[1]) add("dossier", dossierOnly[1]);
  }

  return [...found.values()];
}

/** Attach extracted identifiers into document.metadata (non-destructive). */
export function attachNlIdentifiersToDocument(doc: Document): Document {
  const ids = extractNlIdentifiers({
    externalId: doc.externalId,
    title: doc.title,
    sourceUrl: doc.sourceUrl,
    source: doc.source,
    metadata: doc.metadata,
  });
  if (ids.length === 0) return doc;

  const nextMeta: Record<string, string | number | boolean | null> = {
    ...doc.metadata,
  };
  for (const id of ids) {
    const key = `id_${id.idType}`;
    // Keep first value; multi-values stay in id_crosswalk JSON.
    if (nextMeta[key] == null) nextMeta[key] = id.idValue;
  }
  nextMeta.id_crosswalk = ids.map((i) => `${i.idType}:${i.idValue}`).join("|");
  return { ...doc, metadata: nextMeta };
}

export type NlCrossWalkLink = {
  idType: NlIdType;
  idValue: string;
  documents: Array<{ id: string; source: DocumentSource; externalId: string }>;
};

/**
 * Group documents that share an identifier. Does not merge — callers can
 * surface "related" links in UI or write bm_document_relations later.
 */
export function findNlCrossWalkLinks(documents: Document[]): NlCrossWalkLink[] {
  const buckets = new Map<
    string,
    {
      idType: NlIdType;
      idValue: string;
      docs: Map<string, { id: string; source: DocumentSource; externalId: string }>;
    }
  >();

  for (const doc of documents) {
    const ids = extractNlIdentifiers({
      externalId: doc.externalId,
      title: doc.title,
      sourceUrl: doc.sourceUrl,
      source: doc.source,
      metadata: doc.metadata,
    });
    for (const id of ids) {
      // Skip very generic types that collide across unrelated docs.
      if (id.idType === "ic_slug" || id.idType === "tk_guid") continue;
      const key = `${id.idType}:${id.idValue.toLowerCase()}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { idType: id.idType, idValue: id.idValue, docs: new Map() };
        buckets.set(key, bucket);
      }
      bucket.docs.set(doc.id, {
        id: doc.id,
        source: doc.source,
        externalId: doc.externalId,
      });
    }
  }

  return [...buckets.values()]
    .filter((b) => b.docs.size > 1)
    .map((b) => ({
      idType: b.idType,
      idValue: b.idValue,
      documents: [...b.docs.values()],
    }));
}

/** Pick preferred document among cross-linked peers (no merge). */
export function preferCanonicalDocument(
  docs: Array<{ source: DocumentSource }>,
): DocumentSource | null {
  if (docs.length === 0) return null;
  let best: DocumentSource | null = null;
  let bestScore = -1;
  for (const doc of docs) {
    const score = NL_SOURCE_CANONICAL_PRIORITY[doc.source] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      best = doc.source;
    }
  }
  return best;
}

/** Rows ready for `bm_document_identifiers` upsert. */
export function toIdentifierRows(
  documentVersionId: string,
  identifiers: NlIdentifier[],
): Array<{ document_version_id: string; id_type: string; id_value: string }> {
  return identifiers.map((id) => ({
    document_version_id: documentVersionId,
    id_type: id.idType,
    id_value: id.idValue,
  }));
}
