import type { Document, LegislativeDossier, SourceSyncStatus } from "@/lib/types";
import { upsertDocuments, upsertEuDocuments } from "@/lib/data/repository";
import { emitDocumentsUpdated } from "@/lib/data/live-status";
import { refreshEuDossiers, upsertEuDossiers } from "@/lib/eu/store";
import { invalidateLiveStore, ensureHydrated } from "@/lib/data/live-store";
import { usesLocalCatalog } from "@/lib/supabase/config";

export interface SyncBatchResult {
  sourceId: string;
  imported: number;
  documents?: Document[];
  dossiers?: LegislativeDossier[];
  status?: SourceSyncStatus;
  error?: string;
}

export interface SyncApiResponse {
  ok: boolean;
  error?: string;
  persistWarning?: string | null;
  documents?: Document[];
  imported?: number;
  sampleTitles?: string[];
  results?: SyncBatchResult[];
}

export interface ApplySyncOutcome {
  totalDocuments: number;
  errors: Array<{ sourceId: string; message: string }>;
}

export interface SyncRequestOptions {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  maxPages?: number;
  page?: number;
}

export async function postSourceSync(
  sourceId: string,
  options?: SyncRequestOptions,
): Promise<SyncApiResponse> {
  const response = await fetch("/api/sources/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceId, ...options }),
  });
  const data = (await response.json()) as SyncApiResponse & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error ?? "Synchronisatie mislukt");
  }
  return data;
}

function collectBatchErrors(
  results: SyncBatchResult[],
  errors: Array<{ sourceId: string; message: string }>,
): void {
  for (const item of results) {
    if (item.status?.status === "error" || item.error) {
      errors.push({
        sourceId: item.sourceId,
        message:
          item.error ??
          item.status?.errorMessage ??
          "Synchronisatie mislukt",
      });
    }
  }
}

/** Upserts sync API results into the client catalog (same path as /admin/sources). */
export function applySyncResponse(
  data: SyncApiResponse,
  area: "NL" | "EU",
): ApplySyncOutcome {
  const errors: Array<{ sourceId: string; message: string }> = [];
  let totalDocuments = 0;

  if (data.results?.length) {
    collectBatchErrors(data.results, errors);

    // Batch upserts: per-source upsert + localStorage rewrite freezes the UI
    // on large catalogs.
    if (area === "EU") {
      const allDocuments: Document[] = [];
      const allDossiers: LegislativeDossier[] = [];
      for (const item of data.results) {
        if (item.documents?.length) {
          allDocuments.push(...item.documents);
          totalDocuments += item.documents.length;
        } else if (item.imported > 0) {
          totalDocuments += item.imported;
        }
        if (item.dossiers?.length) {
          allDossiers.push(...item.dossiers);
        }
      }
      if (allDocuments.length > 0) {
        upsertEuDocuments(allDocuments, { rebuildDossiers: false });
      }
      if (allDossiers.length > 0) {
        upsertEuDossiers(allDossiers);
      }
      // Rebuild only when the API did not return dossiers (avoid double work).
      if (allDocuments.length > 0 && allDossiers.length === 0) {
        refreshEuDossiers();
      }
    } else {
      const allDocuments: Document[] = [];
      for (const item of data.results) {
        if (item.documents?.length) {
          allDocuments.push(...item.documents);
          totalDocuments += item.documents.length;
        } else if (item.imported > 0) {
          totalDocuments += item.imported;
        }
      }
      if (allDocuments.length > 0) {
        upsertDocuments(allDocuments);
      }
    }
  } else if (data.documents?.length) {
    if (area === "EU") {
      upsertEuDocuments(data.documents);
    } else {
      upsertDocuments(data.documents);
    }
    totalDocuments += data.documents.length;
  } else if (data.imported) {
    totalDocuments += data.imported;
  }

  return { totalDocuments, errors };
}

/**
 * Refreshes the Supabase-backed NL + EU caches after a server-side sync.
 * When persist failed, keep in-memory upserts — re-hydrating would wipe them
 * against an empty/failed DB and make a successful sync look empty.
 */
export async function refreshLiveCatalogIfNeeded(options?: {
  persistWarning?: string | null;
}): Promise<void> {
  if (usesLocalCatalog()) return;
  if (options?.persistWarning) {
    emitDocumentsUpdated();
    return;
  }
  invalidateLiveStore();
  await ensureHydrated();
  emitDocumentsUpdated();
}

/** Sync all live EU sources and upsert into the client catalog (same as admin EU tab). */
export async function syncEuSourcesFromClient(): Promise<ApplySyncOutcome> {
  const data = await postSourceSync("all_eu");
  return applySyncResponse(data, "EU");
}
