import { isEuDemoSeedEnabled, usesLocalCatalog } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/client";
import {
  mapDocumentRow,
  mapDossierRow,
  type BmDocumentRow,
  type BmEuDossierRow,
} from "@/lib/supabase/mappers";
import { EU_CELLAR_ADAPTER_VERSION } from "@/lib/sources/eu/cellar-sparql";
import { EP_OPEN_DATA_ADAPTER_VERSION } from "@/lib/sources/eu/ep-open-data-client";
import { rebuildEuDossiersFromDocuments } from "@/lib/eu/dossier-service";
import { SEED_EU_DOCUMENTS } from "@/lib/eu/seed-documents";
import { SEED_EU_DOSSIERS } from "@/lib/eu/seed-dossiers";
import { SEED_EU_MONITORS } from "@/lib/eu/seed-monitors";
import type {
  Document,
  DossierDocumentLink,
  LegislativeDossier,
  Monitor,
  MonitorFilter,
  NotificationChannel,
  NotificationFrequency,
  UserFeedback,
} from "@/lib/types";

/**
 * In-memory EU catalog. In demo mode (or with `NEXT_PUBLIC_EU_DEMO_SEED=true`)
 * it starts from seed data; in live mode it starts empty until live adapters
 * populate it (see `EU_EMPTY_BANNER`).
 */
interface EuState {
  documents: Document[];
  dossiers: LegislativeDossier[];
  monitors: Monitor[];
}

function emptyEuState(): EuState {
  return { documents: [], dossiers: [], monitors: [] };
}

function cloneEuSeed(): EuState {
  return structuredClone({
    documents: SEED_EU_DOCUMENTS,
    dossiers: SEED_EU_DOSSIERS,
    monitors: SEED_EU_MONITORS,
  });
}

function initialEuState(): EuState {
  return isEuDemoSeedEnabled() ? cloneEuSeed() : emptyEuState();
}

let state: EuState = initialEuState();

/** Combined version — bump either adapter constant to invalidate stale browser cache. */
export const EU_LIVE_CATALOG_VERSION = `${EU_CELLAR_ADAPTER_VERSION}.${EP_OPEN_DATA_ADAPTER_VERSION}`;

/** Persisted EU documents synced via `/admin/sources` (tab EU). */
const EU_LIVE_DOCS_STORAGE_KEY = "bm:eu-live-documents";
const EU_LIVE_DOCS_VERSION_KEY = "bm:eu-live-docs-version";
const EU_LIVE_DOSSIERS_STORAGE_KEY = "bm:eu-live-dossiers";
let euLiveDocsHydratedFromStorage = false;

function notifyEuDocumentsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("bm:documents-updated"));
  }
}

function readPersistedEuDocuments(): Document[] {
  if (typeof window === "undefined") return [];
  try {
    const version = window.localStorage.getItem(EU_LIVE_DOCS_VERSION_KEY);
    if (version !== EU_LIVE_CATALOG_VERSION) {
      window.localStorage.removeItem(EU_LIVE_DOCS_STORAGE_KEY);
      window.localStorage.removeItem(EU_LIVE_DOSSIERS_STORAGE_KEY);
      window.localStorage.setItem(EU_LIVE_DOCS_VERSION_KEY, EU_LIVE_CATALOG_VERSION);
      return [];
    }
    const raw = window.localStorage.getItem(EU_LIVE_DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Document[]) : [];
  } catch {
    return [];
  }
}

function writePersistedEuDocuments(): void {
  // Full live mode persists to Supabase; localStorage is guest/demo only.
  if (typeof window === "undefined" || !usesLocalCatalog()) return;
  try {
    const liveDocuments = state.documents.filter(
      (doc) => !doc.metadata.isDemoSeed,
    );
    window.localStorage.setItem(
      EU_LIVE_DOCS_STORAGE_KEY,
      JSON.stringify(liveDocuments),
    );
    writePersistedEuDossiers();
  } catch {
    // Storage full/unavailable — synced documents still work for this tab.
  }
}

function readPersistedEuDossiers(): LegislativeDossier[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(EU_LIVE_DOSSIERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LegislativeDossier[]) : [];
  } catch {
    return [];
  }
}

function writePersistedEuDossiers(): void {
  if (typeof window === "undefined" || !usesLocalCatalog()) return;
  try {
    const liveDossiers = state.dossiers.filter(
      (d) => d.id.startsWith("eu-dos-live-") || isUuidLike(d.id),
    );
    window.localStorage.setItem(
      EU_LIVE_DOSSIERS_STORAGE_KEY,
      JSON.stringify(liveDossiers),
    );
  } catch {
    // Storage unavailable — dossiers still work for this tab.
  }
}

function isUuidLike(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function syncEuDossiersFromDocuments(): void {
  if (isEuDemoSeedEnabled()) return;
  const rebuilt = rebuildEuDossiersFromDocuments(state.documents, state.dossiers);
  state.dossiers = [
    ...state.dossiers.filter(
      (d) => !d.id.startsWith("eu-dos-live-") && !isUuidLike(d.id),
    ),
    ...rebuilt,
  ];
  writePersistedEuDocuments();
  writePersistedEuDossiers();
  notifyEuDocumentsChanged();
}

/** Restores previously-synced EU documents from `localStorage` (guest/demo). */
export function hydrateEuDocumentsFromStorage(
  options?: { notify?: boolean },
): void {
  if (euLiveDocsHydratedFromStorage || typeof window === "undefined") return;
  if (!usesLocalCatalog()) return;
  euLiveDocsHydratedFromStorage = true;

  const notify = options?.notify !== false;
  const persistedDossiers = readPersistedEuDossiers();
  if (persistedDossiers.length > 0) {
    upsertEuDossiers(persistedDossiers, { persist: false });
  }

  const persisted = readPersistedEuDocuments();
  if (persisted.length === 0) {
    if (notify && persistedDossiers.length > 0) notifyEuDocumentsChanged();
    return;
  }
  // Skip dossier rebuild when dossiers were restored from storage — rebuilding
  // every hydrate freezes the EU page on large catalogs.
  upsertEuDocuments(persisted, {
    rebuildDossiers: persistedDossiers.length === 0,
    persist: false,
    notify,
  });
}

let euSupabaseHydrationPromise: Promise<void> | null = null;

/**
 * Loads EU documents + dossiers from Supabase into the in-memory EU catalog.
 * Used in full live mode (auth + shared DB). No-op when using local catalog.
 */
export function ensureEuHydratedFromSupabase(): Promise<void> {
  if (usesLocalCatalog()) return Promise.resolve();
  if (!euSupabaseHydrationPromise) {
    euSupabaseHydrationPromise = hydrateEuFromSupabase();
  }
  return euSupabaseHydrationPromise;
}

/** Forces EU catalog to re-load from Supabase on the next ensure call. */
export function invalidateEuSupabaseHydration(): void {
  euSupabaseHydrationPromise = null;
}

async function hydrateEuFromSupabase(): Promise<void> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      state = { ...state, documents: [], dossiers: [] };
      return;
    }

    const [documentResult, dossierResult] = await Promise.all([
      supabase
        .from("bm_documents")
        .select("*, bm_document_topics(topic)")
        .eq("monitoring_area", "EU")
        .order("published_at", { ascending: false })
        .limit(3000),
      supabase
        .from("bm_eu_dossiers")
        .select(
          "*, bm_eu_dossier_identifiers(*), bm_eu_dossier_timeline_events(*)",
        )
        .order("updated_at", { ascending: false })
        .limit(1000),
    ]);

    if (documentResult.error) {
      console.error(
        "[eu-store] load EU documents failed:",
        documentResult.error,
      );
    }
    if (dossierResult.error) {
      console.error(
        "[eu-store] load EU dossiers failed:",
        dossierResult.error,
      );
    }

    const documents = ((documentResult.data ?? []) as BmDocumentRow[]).map(
      (row) => mapDocumentRow(row),
    );
    const dossiers = ((dossierResult.data ?? []) as BmEuDossierRow[]).map(
      (row) => mapDossierRow(row),
    );

    state = {
      ...state,
      documents,
      dossiers,
    };
    notifyEuDocumentsChanged();
  } catch (err) {
    console.error("[eu-store] hydrate from Supabase failed:", err);
  }
}

/**
 * Replace the in-memory EU catalog after a live sync (before/without waiting
 * for a full Supabase re-hydrate). Keeps monitors intact.
 */
export function replaceEuCatalog(
  documents: Document[],
  dossiers: LegislativeDossier[],
): void {
  state = {
    ...state,
    documents: documents.map((doc) => ({ ...doc, monitoringArea: "EU" as const })),
    dossiers,
  };
  writePersistedEuDocuments();
  notifyEuDocumentsChanged();
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function resetEuStore(): void {
  state = initialEuState();
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export function getEuDocuments(): Document[] {
  return state.documents;
}

export interface UpsertEuDocumentsOptions {
  /** When false, skip expensive dossier rebuild (caller batches then refreshes once). Default true. */
  rebuildDossiers?: boolean;
  /** Write guest catalog to localStorage (default true). */
  persist?: boolean;
  /** Emit `bm:documents-updated` (default true). */
  notify?: boolean;
}

/** Merge live EU documents into the in-memory catalog (by id). O(n) via Map. */
export function upsertEuDocuments(
  documents: Document[],
  options?: UpsertEuDocumentsOptions,
): number {
  if (documents.length === 0) return 0;

  const persist = options?.persist !== false;
  const notify = options?.notify !== false;
  const rebuildDossiers = options?.rebuildDossiers !== false;

  const byId = new Map(state.documents.map((doc) => [doc.id, doc]));
  let imported = 0;
  const brandNewIds: string[] = [];

  for (const incoming of documents) {
    const normalized: Document = {
      ...incoming,
      monitoringArea: "EU",
    };
    const existing = byId.get(normalized.id);
    if (existing) {
      byId.set(normalized.id, { ...existing, ...normalized });
    } else {
      byId.set(normalized.id, normalized);
      brandNewIds.push(normalized.id);
      imported += 1;
    }
  }

  state.documents = [
    ...brandNewIds.map((id) => byId.get(id)!),
    ...state.documents.map((doc) => byId.get(doc.id)!),
  ];

  if (!rebuildDossiers) {
    if (persist) writePersistedEuDocuments();
    if (notify) notifyEuDocumentsChanged();
    return imported;
  }

  // syncEuDossiersFromDocuments already persists + notifies
  if (!persist) {
    // Rebuild dossiers in memory without rewriting localStorage.
    if (isEuDemoSeedEnabled()) {
      if (notify) notifyEuDocumentsChanged();
      return imported;
    }
    const rebuilt = rebuildEuDossiersFromDocuments(state.documents, state.dossiers);
    state.dossiers = [
      ...state.dossiers.filter(
        (d) => !d.id.startsWith("eu-dos-live-") && !isUuidLike(d.id),
      ),
      ...rebuilt,
    ];
    if (notify) notifyEuDocumentsChanged();
    return imported;
  }
  syncEuDossiersFromDocuments();
  return imported;
}

/** Merge legislative dossiers (live sync / auto-created). */
export function upsertEuDossiers(
  dossiers: LegislativeDossier[],
  options?: { persist?: boolean },
): number {
  let imported = 0;
  for (const incoming of dossiers) {
    const index = state.dossiers.findIndex((d) => d.id === incoming.id);
    if (index >= 0) {
      state.dossiers[index] = { ...state.dossiers[index], ...incoming };
    } else {
      state.dossiers = [incoming, ...state.dossiers];
      imported += 1;
    }
  }
  if (options?.persist !== false) {
    writePersistedEuDossiers();
  }
  return imported;
}

/** Rebuild live dossiers from linked documents (after sync or manual refresh). */
export function refreshEuDossiers(): LegislativeDossier[] {
  syncEuDossiersFromDocuments();
  return state.dossiers.filter(
    (d) => d.id.startsWith("eu-dos-live-") || isUuidLike(d.id),
  );
}

/** Pending dossier links awaiting manual review (in-memory, session-only). */
let pendingDossierLinks: DossierDocumentLink[] = [];

export function setPendingDossierLinks(links: DossierDocumentLink[]): void {
  pendingDossierLinks = links;
}

export function getPendingDossierLinks(): DossierDocumentLink[] {
  return pendingDossierLinks;
}

export function countEuDocumentsBySource(
  source: Document["source"],
): number {
  return state.documents.filter((doc) => doc.source === source).length;
}

export function getEuDocumentById(id: string): Document | undefined {
  return state.documents.find((d) => d.id === id);
}

export function markEuDocumentRead(
  documentId: string,
  isRead = true,
): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isRead = isRead;
  return doc;
}

export function markEuDocumentHidden(
  documentId: string,
  isHidden = true,
): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isHidden = isHidden;
  return doc;
}

// ---------------------------------------------------------------------------
// Dossiers
// ---------------------------------------------------------------------------

export function getEuDossiers(): LegislativeDossier[] {
  return state.dossiers;
}

export function getEuDossierById(id: string): LegislativeDossier | undefined {
  return state.dossiers.find((d) => d.id === id);
}

/** Documents linked to a dossier, newest first — used on the dossier page. */
export function getDocumentsForDossier(dossierId: string): Document[] {
  const dossier = state.dossiers.find((d) => d.id === dossierId);
  const linked = new Set(dossier?.linkedDocumentIds ?? []);
  return state.documents
    .filter(
      (doc) => doc.dossierId === dossierId || linked.has(doc.id),
    )
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

// ---------------------------------------------------------------------------
// Monitors
// ---------------------------------------------------------------------------

export function getEuMonitors(): Monitor[] {
  return state.monitors;
}

export function getEuMonitorById(id: string): Monitor | undefined {
  return state.monitors.find((m) => m.id === id);
}

export interface CreateEuMonitorInput {
  name: string;
  query: string;
  minimumContextScore?: number;
  notificationFrequency?: NotificationFrequency;
  notificationChannel?: NotificationChannel;
  notificationEmail?: string | null;
  notificationEventTypes?: Monitor["notificationEventTypes"];
  filters?: Omit<MonitorFilter, "id" | "monitorId">[];
}

export function createEuMonitor(input: CreateEuMonitorInput): Monitor {
  const id = newId("eu-mon");
  const timestamp = nowIso();
  const filters: MonitorFilter[] = (input.filters ?? []).map((f, i) => ({
    id: `${id}-f-${i}`,
    monitorId: id,
    filterType: f.filterType,
    filterValue: f.filterValue,
  }));

  const monitor: Monitor = {
    id,
    userId: "demo-user",
    name: input.name,
    query: input.query,
    minimumContextScore: input.minimumContextScore ?? 30,
    notificationFrequency: input.notificationFrequency ?? "daily",
    notificationChannel: input.notificationChannel ?? "both",
    notificationEmail: input.notificationEmail ?? "demo@beleidsmonitor.nl",
    isActive: true,
    lastCheckedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    filters,
    newMatchCount: 0,
    monitoringArea: "EU",
    notificationEventTypes: input.notificationEventTypes ?? [],
  };
  state.monitors = [monitor, ...state.monitors];
  return monitor;
}

export function updateEuMonitor(
  id: string,
  patch: Partial<
    Pick<
      Monitor,
      | "name"
      | "query"
      | "minimumContextScore"
      | "notificationFrequency"
      | "notificationChannel"
      | "notificationEmail"
      | "isActive"
      | "newMatchCount"
      | "lastCheckedAt"
      | "filters"
      | "notificationEventTypes"
    >
  >,
): Monitor | undefined {
  const monitor = state.monitors.find((m) => m.id === id);
  if (!monitor) return undefined;
  Object.assign(monitor, patch, { updatedAt: nowIso() });
  return monitor;
}

export function duplicateEuMonitor(id: string): Monitor | undefined {
  const source = state.monitors.find((m) => m.id === id);
  if (!source) return undefined;
  const newMonitorId = newId("eu-mon");
  const timestamp = nowIso();
  const copy: Monitor = {
    ...structuredClone(source),
    id: newMonitorId,
    name: `${source.name} (kopie)`,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastCheckedAt: null,
    newMatchCount: 0,
    filters: source.filters.map((f, i) => ({
      ...f,
      id: `${newMonitorId}-f-${i}`,
      monitorId: newMonitorId,
    })),
  };
  state.monitors = [copy, ...state.monitors];
  return copy;
}

export function pauseEuMonitor(id: string): Monitor | undefined {
  return updateEuMonitor(id, { isActive: false });
}

export function resumeEuMonitor(id: string): Monitor | undefined {
  return updateEuMonitor(id, { isActive: true });
}

export function deleteEuMonitor(id: string): boolean {
  const before = state.monitors.length;
  state.monitors = state.monitors.filter((m) => m.id !== id);
  return state.monitors.length < before;
}

export function submitEuFeedback(
  documentId: string,
  feedbackType: UserFeedback["feedbackType"],
  comment?: string | null,
  monitorId?: string | null,
): UserFeedback {
  return {
    id: newId("eu-fb"),
    userId: "demo-user",
    documentId,
    monitorId: monitorId ?? null,
    feedbackType,
    comment: comment ?? null,
    createdAt: nowIso(),
  };
}
