import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  documentToRow,
  dossierExternalKey,
  dossierToRow,
} from "@/lib/supabase/mappers";
import type { Document, LegislativeDossier } from "@/lib/types";

/** Prefer service-role (cron) when set; otherwise cookie session (logged-in sync). */
async function getPersistClient(): Promise<SupabaseClient> {
  return createServiceClient() ?? (await createClient());
}

export interface PersistResult {
  ok: boolean;
  persisted: number;
  error?: string;
  /** Maps adapter/client document id → Postgres UUID. */
  documentIdByClientId?: Map<string, string>;
  /** Maps `source:externalId` → Postgres UUID. */
  documentIdBySourceKey?: Map<string, string>;
  /** Maps adapter/client dossier id → Postgres UUID. */
  dossierIdByClientId?: Map<string, string>;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function remapId(id: string, map: Map<string, string>): string {
  return map.get(id) ?? id;
}

function remapIdList(ids: string[], map: Map<string, string>): string[] {
  return ids.map((id) => remapId(id, map));
}

/**
 * Upserts synced documents (and their topics) into the shared Supabase
 * catalog (`bm_documents` / `bm_document_topics`). Uses the request's
 * cookie-based session, so it relies on the "authenticated can insert/update
 * bm_documents" RLS policy — the caller must be logged in. Best-effort: any
 * failure is reported but never throws, so a sync can still return the
 * freshly-fetched documents for the in-memory catalog even if persistence
 * fails (e.g. migration not applied yet, or user not authenticated).
 */
/**
 * Keep PostgREST/Postgres statements under statement_timeout on large catalogs.
 * Generated `search_vector` (dutch) + GIN makes even moderate upserts expensive;
 * 75 still timed out under OEP pageBudget=5 — prefer 40 with half-chunk retry.
 */
const DOCUMENT_UPSERT_CHUNK = 40;
const TOPIC_UPSERT_CHUNK = 150;
const UPSERT_TIMEOUT_MIN_CHUNK = 10;

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function isStatementTimeout(message: string | undefined): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  return (
    m.includes("statement timeout") ||
    m.includes("canceling statement") ||
    m.includes("57014")
  );
}

type DocUpsertRow = { id: string; source: string; external_id: string };

async function upsertDocumentChunkWithRetry(
  supabase: SupabaseClient,
  rowChunk: Record<string, unknown>[],
): Promise<{ ok: true; rows: DocUpsertRow[] } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("bm_documents")
    .upsert(rowChunk, { onConflict: "source,external_id" })
    .select("id, source, external_id");

  if (!error) {
    return {
      ok: true,
      rows: (data ?? []).map((row) => ({
        id: row.id as string,
        source: row.source as string,
        external_id: row.external_id as string,
      })),
    };
  }

  if (
    !isStatementTimeout(error.message) ||
    rowChunk.length <= UPSERT_TIMEOUT_MIN_CHUNK
  ) {
    return { ok: false, error: error.message };
  }

  const mid = Math.ceil(rowChunk.length / 2);
  const left = await upsertDocumentChunkWithRetry(
    supabase,
    rowChunk.slice(0, mid),
  );
  if (!left.ok) return left;
  const right = await upsertDocumentChunkWithRetry(
    supabase,
    rowChunk.slice(mid),
  );
  if (!right.ok) return right;
  return { ok: true, rows: [...left.rows, ...right.rows] };
}

export async function persistDocumentsToSupabase(
  documents: Document[],
): Promise<PersistResult> {
  if (documents.length === 0) return { ok: true, persisted: 0 };

  try {
    const supabase = await getPersistClient();
    // Postgres rejects upserts that touch the same conflict key twice in one
    // statement (common when BWB/OEP pages contain duplicate identifiers).
    // Keep the last occurrence per (source, externalId).
    const dedupedBySourceKey = new Map<string, Document>();
    for (const doc of documents) {
      dedupedBySourceKey.set(`${doc.source}:${doc.externalId}`, doc);
    }
    const uniqueDocuments = [...dedupedBySourceKey.values()];

    // `document.id` is a stable synthetic key (e.g. "tk-...") from the
    // source adapters, not a uuid — let Postgres generate the real id and
    // resolve on the (source, external_id) unique constraint instead.
    const rows = uniqueDocuments.map((doc) => {
      const { id: _clientId, ...row } = documentToRow(doc);
      void _clientId;
      return row;
    });

    const upserted: DocUpsertRow[] = [];
    for (const rowChunk of chunkArray(rows, DOCUMENT_UPSERT_CHUNK)) {
      const result = await upsertDocumentChunkWithRetry(supabase, rowChunk);
      if (!result.ok) {
        return {
          ok: false,
          persisted: upserted.length,
          error: result.error,
        };
      }
      upserted.push(...result.rows);
    }

    const documentIdBySourceKey = new Map(
      upserted.map((row) => [
        `${row.source}:${row.external_id}`,
        row.id,
      ]),
    );
    const documentIdByClientId = new Map<string, string>();
    for (const doc of documents) {
      const uuid = documentIdBySourceKey.get(`${doc.source}:${doc.externalId}`);
      if (uuid) documentIdByClientId.set(doc.id, uuid);
    }

    const documentIds = [...documentIdBySourceKey.values()];
    if (documentIds.length > 0) {
      for (const idChunk of chunkArray(documentIds, DOCUMENT_UPSERT_CHUNK)) {
        const { error: deleteError } = await supabase
          .from("bm_document_topics")
          .delete()
          .in("document_id", idChunk);
        if (deleteError) {
          return {
            ok: false,
            persisted: documentIds.length,
            error: deleteError.message,
            documentIdByClientId,
            documentIdBySourceKey,
          };
        }
      }

      const topicRows = uniqueDocuments.flatMap((doc) => {
        const documentId = documentIdBySourceKey.get(
          `${doc.source}:${doc.externalId}`,
        );
        if (!documentId) return [];
        return doc.topics.map((topic) => ({ document_id: documentId, topic }));
      });

      for (const topicChunk of chunkArray(topicRows, TOPIC_UPSERT_CHUNK)) {
        const { error: topicsError } = await supabase
          .from("bm_document_topics")
          .upsert(topicChunk, { onConflict: "document_id,topic" });
        if (topicsError) {
          return {
            ok: false,
            persisted: documentIds.length,
            error: topicsError.message,
            documentIdByClientId,
            documentIdBySourceKey,
          };
        }
      }
    }

    return {
      ok: true,
      persisted: documentIds.length,
      documentIdByClientId,
      documentIdBySourceKey,
    };
  } catch (err) {
    return {
      ok: false,
      persisted: 0,
      error: err instanceof Error ? err.message : "Onbekende fout bij opslaan",
    };
  }
}

/**
 * Upserts EU legislative dossiers (+ identifiers + timeline) into Supabase.
 * Remaps linked document ids using the map from `persistDocumentsToSupabase`.
 * After upsert, updates `bm_documents.dossier_id` for remapped links.
 */
export async function persistEuDossiersToSupabase(
  dossiers: LegislativeDossier[],
  documentIdByClientId: Map<string, string> = new Map(),
): Promise<PersistResult> {
  if (dossiers.length === 0) {
    return { ok: true, persisted: 0, dossierIdByClientId: new Map() };
  }

  try {
    const supabase = await getPersistClient();

    const remapped = dossiers.map((dossier) => {
      const linkedDocumentIds = remapIdList(
        dossier.linkedDocumentIds,
        documentIdByClientId,
      );
      const linkedVoteDocumentIds = remapIdList(
        dossier.linkedVoteDocumentIds,
        documentIdByClientId,
      );
      const linkedDelegatedActIds = remapIdList(
        dossier.linkedDelegatedActIds,
        documentIdByClientId,
      );
      const linkedImplementingActIds = remapIdList(
        dossier.linkedImplementingActIds,
        documentIdByClientId,
      );
      const timeline = dossier.timeline.map((event) => ({
        ...event,
        documentId: event.documentId
          ? remapId(event.documentId, documentIdByClientId)
          : event.documentId,
      }));
      return {
        ...dossier,
        linkedDocumentIds,
        linkedVoteDocumentIds,
        linkedDelegatedActIds,
        linkedImplementingActIds,
        timeline,
      };
    });

    const rows = remapped.map((dossier) => {
      const { id: _clientId, ...row } = dossierToRow(dossier);
      void _clientId;
      return row;
    });

    const { data: upserted, error } = await supabase
      .from("bm_eu_dossiers")
      .upsert(rows, { onConflict: "external_key" })
      .select("id, external_key");

    if (error) {
      return { ok: false, persisted: 0, error: error.message };
    }

    const dossierIdByExternalKey = new Map(
      (upserted ?? []).map((row) => [
        row.external_key as string,
        row.id as string,
      ]),
    );
    const dossierIdByClientId = new Map<string, string>();
    for (const dossier of remapped) {
      const uuid = dossierIdByExternalKey.get(dossierExternalKey(dossier));
      if (uuid) dossierIdByClientId.set(dossier.id, uuid);
    }

    const dossierIds = [...dossierIdByExternalKey.values()];
    if (dossierIds.length > 0) {
      await supabase
        .from("bm_eu_dossier_identifiers")
        .delete()
        .in("dossier_id", dossierIds);
      await supabase
        .from("bm_eu_dossier_timeline_events")
        .delete()
        .in("dossier_id", dossierIds);
    }

    const identifierRows = remapped.flatMap((dossier) => {
      const dossierId = dossierIdByClientId.get(dossier.id);
      if (!dossierId) return [];
      return dossier.identifiers.map((ident) => ({
        dossier_id: dossierId,
        type: ident.type,
        value: ident.value,
      }));
    });

    if (identifierRows.length > 0) {
      const { error: identError } = await supabase
        .from("bm_eu_dossier_identifiers")
        .upsert(identifierRows, { onConflict: "dossier_id,type,value" });
      if (identError) {
        return {
          ok: false,
          persisted: dossierIds.length,
          error: identError.message,
          dossierIdByClientId,
        };
      }
    }

    const timelineRows = remapped.flatMap((dossier) => {
      const dossierId = dossierIdByClientId.get(dossier.id);
      if (!dossierId) return [];
      return dossier.timeline.map((event) => {
        const remappedDocId = event.documentId
          ? remapId(event.documentId, documentIdByClientId)
          : null;
        return {
          dossier_id: dossierId,
          event_date: event.date,
          event_type: event.eventType,
          description: event.description,
          institution: event.institution,
          document_id:
            remappedDocId && isUuid(remappedDocId) ? remappedDocId : null,
          official_source_url: event.officialSourceUrl ?? null,
          source_url: event.sourceUrl,
          ai_enhanced: event.aiEnhanced ?? false,
        };
      });
    });

    if (timelineRows.length > 0) {
      const { error: timelineError } = await supabase
        .from("bm_eu_dossier_timeline_events")
        .insert(timelineRows);
      if (timelineError) {
        return {
          ok: false,
          persisted: dossierIds.length,
          error: timelineError.message,
          dossierIdByClientId,
        };
      }
    }

    // Point documents at the persisted dossier UUID when we know the mapping.
    const dossierUpdates = remapped.flatMap((dossier) => {
      const dossierUuid = dossierIdByClientId.get(dossier.id);
      if (!dossierUuid) return [];
      return dossier.linkedDocumentIds
        .map((docId) => remapId(docId, documentIdByClientId))
        .filter(isUuid)
        .map((documentId) => ({ documentId, dossierId: dossierUuid }));
    });

    for (const update of dossierUpdates) {
      const { error: updateError } = await supabase
        .from("bm_documents")
        .update({ dossier_id: update.dossierId })
        .eq("id", update.documentId);
      if (updateError) {
        console.warn(
          "[persistEuDossiers] dossier_id update failed:",
          updateError.message,
        );
      }
    }

    return {
      ok: true,
      persisted: dossierIds.length,
      dossierIdByClientId,
      documentIdByClientId,
    };
  } catch (err) {
    return {
      ok: false,
      persisted: 0,
      error:
        err instanceof Error
          ? err.message
          : "Onbekende fout bij opslaan van dossiers",
    };
  }
}

/** Persist EU documents then dossiers in one best-effort pass. */
export async function persistEuCatalogToSupabase(
  documents: Document[],
  dossiers: LegislativeDossier[],
): Promise<PersistResult> {
  const docsWithArea = documents.map((doc) => ({
    ...doc,
    monitoringArea: "EU" as const,
  }));
  const docResult = await persistDocumentsToSupabase(docsWithArea);
  if (!docResult.ok) return docResult;

  const dossierResult = await persistEuDossiersToSupabase(
    dossiers,
    docResult.documentIdByClientId ?? new Map(),
  );
  if (!dossierResult.ok) {
    return {
      ok: false,
      persisted: docResult.persisted + dossierResult.persisted,
      error: dossierResult.error,
      documentIdByClientId: docResult.documentIdByClientId,
      documentIdBySourceKey: docResult.documentIdBySourceKey,
      dossierIdByClientId: dossierResult.dossierIdByClientId,
    };
  }

  return {
    ok: true,
    persisted: docResult.persisted + dossierResult.persisted,
    documentIdByClientId: docResult.documentIdByClientId,
    documentIdBySourceKey: docResult.documentIdBySourceKey,
    dossierIdByClientId: dossierResult.dossierIdByClientId,
  };
}
