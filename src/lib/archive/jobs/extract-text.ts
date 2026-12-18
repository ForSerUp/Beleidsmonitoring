import {
  claimExtractBatch,
  completeOutbox,
  createSyncRun,
  updateSyncRun,
} from "@/lib/archive/persist";
import {
  getInteractiveExtractCap,
  isArchivePipelineEnabled,
} from "@/lib/archive/config";
import {
  extractLooksSuccessful,
  isPermanentExtractSkip,
} from "@/lib/archive/text-quality";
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
import { enrichKoopDocumentWithText } from "@/lib/sources/koop-text-extract";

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

async function enrichDocumentForArchive(doc: Document): Promise<Document> {
  if (doc.source === "tweede_kamer") {
    const { enrichDocumentWithResourceText } = await import(
      "@/lib/sources/tweede-kamer-resource"
    );
    return enrichDocumentWithResourceText(doc, { archiveMode: true });
  }

  if (
    doc.source === "officiele_bekendmakingen" ||
    doc.source === "bwb" ||
    doc.source === "rijksoverheid" ||
    doc.source === "eerste_kamer"
  ) {
    return enrichKoopDocumentWithText(doc, { archiveMode: true });
  }

  return doc;
}

function extractSucceeded(doc: Document, before: Document): boolean {
  return extractLooksSuccessful(doc.metadata, doc.bodyText, before.bodyText);
}

/** Permanent skip: no URL/asset to extract from — retry won't help. */
function hasNoExtractableAsset(doc: Document): boolean {
  if (doc.source === "tweede_kamer") {
    return !doc.metadata.contentType;
  }
  if (doc.source === "bwb") {
    return typeof doc.metadata.toestandXmlUrl !== "string";
  }
  if (
    doc.source === "officiele_bekendmakingen" ||
    doc.source === "rijksoverheid" ||
    doc.source === "eerste_kamer"
  ) {
    return !doc.sourceUrl?.trim() && !doc.metadata.identifier;
  }
  return true;
}

function extractFailureReason(doc: Document): string {
  if (typeof doc.metadata.resourceNote === "string" && doc.metadata.resourceNote) {
    return doc.metadata.resourceNote;
  }
  return "extract mislukt of geen tekst";
}

/**
 * Archive extract path: no interactive 25-cap.
 * Processes outbox extract_text events or an explicit document list.
 */
export async function processExtractOutbox(options?: {
  limit?: number;
  resolveDocument?: (payload: Record<string, unknown>) => Promise<Document | null>;
}): Promise<{ processed: number; extracted: number; failed: number; skipped: number }> {
  if (!isArchivePipelineEnabled()) {
    return { processed: 0, extracted: 0, failed: 0, skipped: 0 };
  }

  const extractEvents = await claimExtractBatch(options?.limit ?? 50);
  let failed = 0;
  let skipped = 0;

  const resolve = options?.resolveDocument ?? defaultResolveDocument;
  const extractedDocs: Array<{ eventId: string; doc: Document }> = [];
  const skipFlagDocs: Document[] = [];

  for (const event of extractEvents) {
    try {
      const doc = await resolve(event.payload);
      if (!doc) {
        await completeOutbox(event.id, false, "document niet gevonden");
        failed += 1;
        continue;
      }
      const before = doc;
      const enriched = await enrichDocumentForArchive(doc);
      if (extractSucceeded(enriched, before)) {
        extractedDocs.push({ eventId: event.id, doc: enriched });
      } else if (
        isPermanentExtractSkip(enriched.metadata, hasNoExtractableAsset(before))
      ) {
        // Nothing to fetch / permanent failure — mark done so we don't spin forever.
        // Persist failure flags so UI/health can see resourceExtracted=false.
        if (enriched.metadata !== before.metadata) {
          skipFlagDocs.push(enriched);
        }
        skipped += 1;
        await completeOutbox(event.id, true);
      } else {
        failed += 1;
        await completeOutbox(event.id, false, extractFailureReason(enriched));
      }
    } catch (error) {
      failed += 1;
      await completeOutbox(
        event.id,
        false,
        error instanceof Error ? error.message : "extract failed",
      );
    }
  }

  if (skipFlagDocs.length > 0) {
    await persistDocumentsToSupabase(skipFlagDocs);
  }
  const storeFailures = await storeExtractedTexts(extractedDocs);

  return {
    processed: extractEvents.length,
    extracted: extractedDocs.length - storeFailures,
    failed: failed + storeFailures,
    skipped,
  };
}

/**
 * Store extracted texts, then mark their events done. An event is only done
 * once its text is in bm_documents; a failed store puts it back to pending.
 * When the batch upsert fails, store one by one so a single document that
 * cannot be stored does not fail the others. Returns the number not stored.
 */
async function storeExtractedTexts(
  items: Array<{ eventId: string; doc: Document }>,
): Promise<number> {
  if (items.length === 0) return 0;
  const batch = await persistDocumentsToSupabase(items.map((item) => item.doc));
  if (batch.ok) {
    for (const item of items) await completeOutbox(item.eventId, true);
    return 0;
  }
  let notStored = 0;
  for (const item of items) {
    const single = await persistDocumentsToSupabase([item.doc]);
    if (single.ok) {
      await completeOutbox(item.eventId, true);
    } else {
      notStored += 1;
      await completeOutbox(item.eventId, false, `opslaan mislukt: ${single.error ?? "onbekend"}`);
    }
  }
  return notStored;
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
      (doc.source === "tweede_kamer" &&
        typeof doc.metadata.contentType === "string" &&
        !doc.metadata.resourceProcessedAt) ||
      ((doc.source === "officiele_bekendmakingen" || doc.source === "bwb") &&
        !doc.metadata.textExtractedAt &&
        !doc.metadata.resourceProcessedAt),
  );
  if (candidates.length === 0) return documents;

  const { enrichDocumentWithResourceText } = await import(
    "@/lib/sources/tweede-kamer-resource"
  );
  const targets = candidates.slice(0, cap);
  const enrichedById = new Map<string, Document>();
  for (const target of targets) {
    const enriched =
      target.source === "tweede_kamer"
        ? await enrichDocumentWithResourceText(target, { archiveMode: false })
        : await enrichKoopDocumentWithText(target, { archiveMode: false });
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
