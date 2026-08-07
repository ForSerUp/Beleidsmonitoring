import { getAllDocuments } from "@/lib/data/repository";
import { getEuDocuments } from "@/lib/eu/store";
import {
  getLastAutoSyncAt,
  setAutoSyncErrors,
  setLastAutoSyncAt,
  type AutoSyncErrorEntry,
} from "@/lib/sync/auto-sync-storage";
import {
  getSyncIntervalMs,
  isAutoSyncEnabled,
} from "@/lib/sync/config";
import {
  applySyncResponse,
  postSourceSync,
  refreshLiveCatalogIfNeeded,
} from "@/lib/sync/sync-client";
import { isEuDemoSeedEnabled, isGuestLiveMode } from "@/lib/supabase/config";

export type AutoSyncPhase = "NL" | "EU" | "done";

export interface AutoSyncProgress {
  phase: AutoSyncPhase;
}

export interface AutoSyncRunResult {
  nlDocuments: number;
  euDocuments: number;
  errors: AutoSyncErrorEntry[];
  completedAt: string;
}

let syncInFlight: Promise<AutoSyncRunResult> | null = null;

const SUBSTANTIAL_NL_DOCS = 100;
/** Below this, treat the EU catalog as incomplete and run a full ~2-year sync. */
const SUBSTANTIAL_EU_DOCS = 500;

function countLiveNlDocuments(): number {
  return getAllDocuments().filter(
    (doc) => doc.source !== "demo" && !doc.metadata.isDemoSeed,
  ).length;
}

function countLiveEuDocuments(): number {
  return getEuDocuments().filter((doc) => !doc.metadata.isDemoSeed).length;
}

/** True when guest/local catalogs already look populated (skip eager re-sync). */
export function hasSubstantialLocalCatalog(): boolean {
  if (typeof window === "undefined") return false;
  if (!isEuDemoSeedEnabled() && countLiveEuDocuments() >= SUBSTANTIAL_EU_DOCS) {
    return true;
  }
  if (isGuestLiveMode() && countLiveNlDocuments() >= SUBSTANTIAL_NL_DOCS) {
    return true;
  }
  return false;
}

/** Re-sync when live catalogs are empty (e.g. localStorage cleared but sync timestamp kept). */
function isLiveCatalogEmpty(): boolean {
  if (typeof window === "undefined") return false;

  if (!isEuDemoSeedEnabled()) {
    if (countLiveEuDocuments() === 0) return true;
  }

  // Full-live and guest: empty NL catalog must trigger sync (not only guest mode).
  if (countLiveNlDocuments() === 0) return true;

  return false;
}

/**
 * After restoring a large catalog from localStorage without a sync timestamp,
 * stamp "now" so we don't immediately run a full NL+EU sync that freezes the UI.
 */
export function markCatalogRestoredIfNeeded(): void {
  if (!isAutoSyncEnabled()) return;
  if (getLastAutoSyncAt()) return;
  if (!hasSubstantialLocalCatalog()) return;
  setLastAutoSyncAt(new Date().toISOString());
}

export function shouldAutoSync(now = Date.now()): boolean {
  if (!isAutoSyncEnabled()) return false;
  if (isLiveCatalogEmpty()) return true;
  const last = getLastAutoSyncAt();
  if (!last) return true;
  const lastMs = Date.parse(last);
  if (Number.isNaN(lastMs)) return true;
  return now - lastMs >= getSyncIntervalMs();
}

/**
 * Syncs all live NL and EU sources via `/api/sources/sync`, upserts documents
 * into the client stores, and records `lastAutoSyncAt`. Idempotent; concurrent
 * calls share one in-flight promise.
 *
 * NL and EU run sequentially but each phase yields to the event loop so the UI
 * can paint/hydrate before the next heavy network + catalog apply.
 * When a prior sync timestamp exists, requests use `since` for incremental pulls.
 */
export async function runAutoSync(
  onProgress?: (progress: AutoSyncProgress) => void,
): Promise<AutoSyncRunResult> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const errors: AutoSyncErrorEntry[] = [];
    let nlDocuments = 0;
    let euDocuments = 0;
    const startedAt = new Date().toISOString();
    const lastSync = getLastAutoSyncAt();
    // First / cold sync: full ~2-year EU window (NL-style). Later runs stay
    // incremental — unless the local EU catalog is still thin (old 90-day sync).
    const nlOptions = lastSync ? { since: lastSync } : undefined;
    const euCatalogThin = countLiveEuDocuments() < SUBSTANTIAL_EU_DOCS;
    const euOptions =
      lastSync && !euCatalogThin
        ? { since: lastSync }
        : { historical: true as const };

    const yieldToUi = () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });

    onProgress?.({ phase: "NL" });
    try {
      const nlData = await postSourceSync("all", nlOptions);
      await yieldToUi();
      const nlOutcome = applySyncResponse(nlData, "NL");
      nlDocuments = nlOutcome.totalDocuments;
      for (const err of nlOutcome.errors) {
        errors.push({
          area: "NL",
          sourceId: err.sourceId,
          message: err.message,
          at: startedAt,
        });
      }
      await refreshLiveCatalogIfNeeded({
        persistWarning: nlData.persistWarning,
      });
    } catch (error) {
      errors.push({
        area: "NL",
        sourceId: "all",
        message: error instanceof Error ? error.message : "NL-sync mislukt",
        at: startedAt,
      });
    }

    // Let the UI finish painting with cached state before EU sync.
    await yieldToUi();

    onProgress?.({ phase: "EU" });
    try {
      const euData = await postSourceSync("all_eu", euOptions);
      await yieldToUi();
      const euOutcome = applySyncResponse(euData, "EU");
      euDocuments = euOutcome.totalDocuments;
      for (const err of euOutcome.errors) {
        errors.push({
          area: "EU",
          sourceId: err.sourceId,
          message: err.message,
          at: startedAt,
        });
      }
    } catch (error) {
      errors.push({
        area: "EU",
        sourceId: "all_eu",
        message: error instanceof Error ? error.message : "EU-sync mislukt",
        at: startedAt,
      });
    }

    onProgress?.({ phase: "done" });
    const completedAt = new Date().toISOString();
    setLastAutoSyncAt(completedAt);
    setAutoSyncErrors(errors);

    if (errors.length > 0) {
      console.warn("[auto-sync] completed with per-source errors:", errors);
    } else {
      console.info(
        `[auto-sync] completed — NL: ${nlDocuments}, EU: ${euDocuments} documents`,
      );
    }

    return { nlDocuments, euDocuments, errors, completedAt };
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}
