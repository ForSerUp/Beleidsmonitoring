import { getAdapter } from "@/lib/sources/adapters";
import { documentNeedsTextExtract } from "@/lib/archive/jobs/backfill";
import { isArchivePipelineEnabled } from "@/lib/archive/config";
import {
  enqueueExtractText,
  createSyncRun,
  updateSyncRun,
} from "@/lib/archive/persist";
import { createServiceClient } from "@/lib/supabase/admin";
import { persistDocumentsToSupabase } from "@/lib/supabase/sync-documents";
import type { Document } from "@/lib/types";

function documentFromRawPayload(
  sourceId: string,
  payload: Record<string, unknown>,
): Document | null {
  const adapter = getAdapter(sourceId as Document["source"]);
  if (sourceId === "bwb") {
    const metadata =
      payload.metadata && typeof payload.metadata === "object"
        ? (payload.metadata as Record<string, unknown>)
        : {};
    const identifier = String(
      payload.externalId ?? metadata.identifier ?? "",
    ).trim();
    const title = String(payload.title ?? "").trim();
    if (!identifier || !title) return null;
    if (adapter?.normalizeDocument) {
      return adapter.normalizeDocument({
        identifier,
        title,
        type: metadata.type ?? null,
        creator: metadata.creator ?? null,
        authority: metadata.authority ?? null,
        modified: payload.modifiedAt ?? null,
        created: payload.publishedAt ?? null,
        toestandUrl: payload.sourceUrl ?? null,
        toestandXmlUrl: metadata.toestandXmlUrl ?? null,
      });
    }
  }

  if (adapter?.normalizeDocument) {
    try {
      return adapter.normalizeDocument(payload);
    } catch {
      // fall through to minimal mapping
    }
  }

  const externalId = String(payload.externalId ?? payload.id ?? "").trim();
  const title = String(payload.title ?? "").trim();
  if (!externalId || !title) return null;

  const publishedAt = String(
    payload.publishedAt ?? payload.modifiedAt ?? new Date().toISOString(),
  );
  const modifiedAt = String(payload.modifiedAt ?? publishedAt);
  const metadata =
    payload.metadata && typeof payload.metadata === "object"
      ? (payload.metadata as Record<string, string | number | boolean | null>)
      : {};

  return {
    id: String(payload.id ?? `${sourceId}-${externalId}`),
    externalId,
    source: sourceId as Document["source"],
    title,
    documentType: "Wetsvoorstel",
    publishedAt,
    modifiedAt,
    organisation: "Algemene Zaken",
    author: null,
    summary: title,
    bodyText: title,
    sourceUrl: String(payload.sourceUrl ?? ""),
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata,
    createdAt: new Date().toISOString(),
  };
}

export type RehydrateResult = {
  ok: boolean;
  scanned: number;
  persisted: number;
  skipped: number;
  hasMore: boolean;
  message?: string;
};

/**
 * Bounded raw → bm_documents rehydrate for sources where raw exists but
 * normalised rows are missing (e.g. BWB after silent persist failures).
 */
export async function rehydrateSourceFromRaw(input: {
  sourceId: string;
  batchSize?: number;
  offset?: number;
  fetchMissingOnly?: boolean;
}): Promise<RehydrateResult> {
  if (!isArchivePipelineEnabled()) {
    return {
      ok: false,
      scanned: 0,
      persisted: 0,
      skipped: 0,
      hasMore: false,
      message: "ARCHIVE_PIPELINE_ENABLED staat uit",
    };
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return {
      ok: false,
      scanned: 0,
      persisted: 0,
      skipped: 0,
      hasMore: false,
      message: "Geen service-role client",
    };
  }

  const batchSize = Math.min(Math.max(input.batchSize ?? 50, 1), 200);
  const offset = Math.max(input.offset ?? 0, 0);

  const run = await createSyncRun({
    sourceId: input.sourceId,
    runType: "reconcile",
    streamKey: "rehydrate",
  });
  if (run) {
    await updateSyncRun(run.id, {
      status: "running",
      startedAt: new Date().toISOString(),
    });
  }

  const { data: rawRows, error } = await supabase
    .from("bm_raw_records")
    .select("external_id, payload")
    .eq("source_id", input.sourceId)
    .eq("is_tombstone", false)
    .order("external_id", { ascending: true })
    .range(offset, offset + batchSize - 1);

  if (error) {
    if (run) {
      await updateSyncRun(run.id, {
        status: "failed",
        errorMessage: error.message,
        finishedAt: new Date().toISOString(),
      });
    }
    return {
      ok: false,
      scanned: 0,
      persisted: 0,
      skipped: 0,
      hasMore: false,
      message: error.message,
    };
  }

  const rows = rawRows ?? [];
  let existingKeys = new Set<string>();
  if (input.fetchMissingOnly !== false && rows.length > 0) {
    const externalIds = rows.map((r) => r.external_id as string);
    const { data: existing } = await supabase
      .from("bm_documents")
      .select("external_id")
      .eq("source", input.sourceId)
      .in("external_id", externalIds);
    existingKeys = new Set((existing ?? []).map((r) => r.external_id as string));
  }

  const documents: Document[] = [];
  let skipped = 0;
  const seenKeys = new Set<string>();
  for (const row of rows) {
    if (existingKeys.has(row.external_id as string)) {
      skipped += 1;
      continue;
    }
    const payload = row.payload as Record<string, unknown>;
    const doc = documentFromRawPayload(input.sourceId, payload);
    if (!doc) {
      skipped += 1;
      continue;
    }
    const key = `${doc.source}:${doc.externalId}`;
    if (seenKeys.has(key)) {
      skipped += 1;
      continue;
    }
    seenKeys.add(key);
    documents.push(doc);
  }

  let persisted = 0;
  if (documents.length > 0) {
    const result = await persistDocumentsToSupabase(documents);
    if (!result.ok) {
      if (run) {
        await updateSyncRun(run.id, {
          status: "failed",
          errorMessage: result.error ?? "Persist mislukt",
          finishedAt: new Date().toISOString(),
        });
      }
      return {
        ok: false,
        scanned: rows.length,
        persisted: 0,
        skipped,
        hasMore: rows.length >= batchSize,
        message: result.error ?? "Persist mislukt",
      };
    }
    persisted = result.persisted;

    const queued = await enqueueExtractText(
      documents
        .filter((doc) => documentNeedsTextExtract(doc))
        .map((doc) => ({
          documentId: doc.id,
          externalId: doc.externalId,
          sourceId: doc.source,
        })),
    );
    if (queued.error) {
      if (run) {
        await updateSyncRun(run.id, {
          status: "failed",
          errorMessage: queued.error,
          finishedAt: new Date().toISOString(),
        });
      }
      return {
        ok: false,
        scanned: rows.length,
        persisted,
        skipped,
        hasMore: rows.length >= batchSize,
        message: queued.error,
      };
    }
  }

  if (run) {
    await updateSyncRun(run.id, {
      status: "completed",
      counters: { normalised: persisted, rawStored: rows.length },
      finishedAt: new Date().toISOString(),
    });
  }

  return {
    ok: true,
    scanned: rows.length,
    persisted,
    skipped,
    hasMore: rows.length >= batchSize,
  };
}
