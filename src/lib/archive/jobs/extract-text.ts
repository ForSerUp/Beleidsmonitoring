import {
  claimOutboxBatch,
  completeOutbox,
  createSyncRun,
  updateSyncRun,
} from "@/lib/archive/persist";
import {
  getInteractiveExtractCap,
  isArchivePipelineEnabled,
} from "@/lib/archive/config";
import type { Document } from "@/lib/types";
import { persistDocumentsToSupabase } from "@/lib/supabase/sync-documents";
import { createServiceClient } from "@/lib/supabase/admin";
import { mapDocumentRow } from "@/lib/supabase/mappers";
import type { BmDocumentRow } from "@/lib/supabase/mappers";
import {
  TK_ODATA,
  normalizeTweedeKamerDocument,
  type TkDocumentRaw,
} from "@/lib/sources/tweede-kamer";

/** Resolve outbox payload → Document without preview extract (archiveMode later). */
async function defaultResolveDocument(
  payload: Record<string, unknown>,
): Promise<Document | null> {
  const externalId =
    typeof payload.externalId === "string" ? payload.externalId : null;
  const sourceId =
    typeof payload.sourceId === "string" ? payload.sourceId : null;
  if (!externalId || !sourceId) return null;

  if (sourceId === "tweede_kamer") {
    const response = await fetch(
      `${TK_ODATA}/Document(${externalId})?$expand=Zaak`,
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as TkDocumentRaw;
    if (data.Verwijderd) return null;
    return normalizeTweedeKamerDocument(data);
  }

  const supabase = createServiceClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("bm_documents")
    .select("*")
    .eq("source", sourceId)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!data) return null;
  return mapDocumentRow(data as BmDocumentRow);
}

/**
 * Archive extract path: no interactive 25-cap.
 * Processes outbox extract_text events or an explicit document list.
 */
export async function processExtractOutbox(options?: {
  limit?: number;
  resolveDocument?: (payload: Record<string, unknown>) => Promise<Document | null>;
}): Promise<{ processed: number; extracted: number; failed: number }> {
  if (!isArchivePipelineEnabled()) {
    return { processed: 0, extracted: 0, failed: 0 };
  }

  const batch = await claimOutboxBatch(options?.limit ?? 50);
  const extractEvents = batch.filter((e) => e.event_type === "extract_text");
  let extracted = 0;
  let failed = 0;

  const { enrichDocumentWithResourceText } = await import(
    "@/lib/sources/tweede-kamer-resource"
  );
  const resolve = options?.resolveDocument ?? defaultResolveDocument;
  const enrichedBatch: Document[] = [];

  for (const event of extractEvents) {
    try {
      const doc = await resolve(event.payload);
      if (!doc) {
        await completeOutbox(event.id, false, "document niet gevonden");
        failed += 1;
        continue;
      }
      const enriched = await enrichDocumentWithResourceText(doc, {
        archiveMode: true,
      });
      if (enriched.metadata.resourceProcessedAt) {
        extracted += 1;
        enrichedBatch.push(enriched);
      }
      await completeOutbox(event.id, true);
    } catch (error) {
      failed += 1;
      await completeOutbox(
        event.id,
        false,
        error instanceof Error ? error.message : "extract failed",
      );
    }
  }

  if (enrichedBatch.length > 0 && createServiceClient()) {
    await persistDocumentsToSupabase(enrichedBatch);
  }

  return { processed: extractEvents.length, extracted, failed };
}

/**
 * Interactive sync preview enrichment (capped).
 * Archive workers should use processExtractOutbox / enrich with archiveMode.
 */
export async function enrichDocumentsPreview(
  documents: Document[],
  cap = getInteractiveExtractCap(),
): Promise<Document[]> {
  const candidates = documents.filter(
    (doc) =>
      doc.source === "tweede_kamer" &&
      typeof doc.metadata.contentType === "string" &&
      !doc.metadata.resourceProcessedAt,
  );
  if (candidates.length === 0) return documents;

  const { enrichDocumentWithResourceText } = await import(
    "@/lib/sources/tweede-kamer-resource"
  );
  const targets = candidates.slice(0, cap);
  const enrichedById = new Map<string, Document>();
  for (const target of targets) {
    const enriched = await enrichDocumentWithResourceText(target, {
      archiveMode: false,
    });
    enrichedById.set(target.id, enriched);
  }
  return documents.map((doc) => enrichedById.get(doc.id) ?? doc);
}

/** Start an extract run record (telemetry). */
export async function startExtractRun(sourceId: string): Promise<string | null> {
  const run = await createSyncRun({
    sourceId,
    runType: "extract",
    streamKey: "extract",
  });
  if (!run) return null;
  await updateSyncRun(run.id, {
    status: "running",
    startedAt: new Date().toISOString(),
  });
  return run.id;
}
