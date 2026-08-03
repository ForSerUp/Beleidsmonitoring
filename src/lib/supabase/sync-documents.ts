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
export async function persistDocumentsToSupabase(
  documents: Document[],
): Promise<PersistResult> {
  if (documents.length === 0) return { ok: true, persisted: 0 };

  try {
    const supabase = await getPersistClient();
    // `document.id` is a stable synthetic key (e.g. "tk-...") from the
    // source adapters, not a uuid — let Postgres generate the real id and
    // resolve on the (source, external_id) unique constraint instead.
    const rows = documents.map((doc) => {
      const { id: _clientId, ...row } = documentToRow(doc);
      void _clientId;
      return row;
    });

    const { data: upserted, error } = await supabase
      .from("bm_documents")
      .upsert(rows, { onConflict: "source,external_id" })
      .select("id, source, external_id");

    if (error) {
      return { ok: false, persisted: 0, error: error.message };
    }

    const documentIdBySourceKey = new Map(
      (upserted ?? []).map((row) => [
        `${row.source}:${row.external_id}`,
        row.id as string,
      ]),
    );
    const documentIdByClientId = new Map<string, string>();
    for (const doc of documents) {
      const uuid = documentIdBySourceKey.get(`${doc.source}:${doc.externalId}`);
      if (uuid) documentIdByClientId.set(doc.id, uuid);
    }

    const documentIds = [...documentIdBySourceKey.values()];
    if (documentIds.length > 0) {
      await supabase
        .from("bm_document_topics")
        .delete()
        .in("document_id", documentIds);

      const topicRows = documents.flatMap((doc) => {
        const documentId = documentIdBySourceKey.get(
          `${doc.source}:${doc.externalId}`,
        );
        if (!documentId) return [];
        return doc.topics.map((topic) => ({ document_id: documentId, topic }));
      });

      if (topicRows.length > 0) {
        const { error: topicsError } = await supabase
          .from("bm_document_topics")
          .upsert(topicRows, { onConflict: "document_id,topic" });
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
