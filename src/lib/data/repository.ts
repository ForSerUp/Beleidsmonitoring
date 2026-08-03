import type {
  AnalysisData,
  Document,
  DocumentType,
  ListDocument,
  ListShare,
  Monitor,
  Notification,
  Organisation,
  SavedList,
  SearchFilters,
  SearchResponse,
  SortOption,
  Topic,
  UserFeedback,
  UserProfile,
} from "@/lib/types";
import { buildAnalysis, searchDocuments } from "@/lib/search/search-service";
import * as store from "@/lib/data/store";
import * as liveStore from "@/lib/data/live-store";
import type { CreateMonitorInput, CreateNotificationInput } from "@/lib/data/store";
import { isDemoMode as checkDemoMode, usesLocalCatalog } from "@/lib/supabase/config";
import { emitDocumentsUpdated } from "@/lib/data/live-status";
import {
  getEuDocumentById,
  hydrateEuDocumentsFromStorage,
  upsertEuDocuments as upsertEuStoreDocuments,
} from "@/lib/eu/store";

// NOTE: intentionally does NOT import `@/lib/sources/adapters` here (unlike
// `/api/sources/sync/route.ts`, which imports it directly). That module pulls
// in `pdf-parse` (Node-only, needs `fs`), and `repository.ts` is imported by
// client components — bundling it client-side breaks `npm run build`.

export function isDemoMode(): boolean {
  return checkDemoMode();
}

export type { CreateMonitorInput, CreateNotificationInput };

export function upsertDocuments(
  documents: Document[],
  options?: Parameters<typeof store.upsertDocuments>[1],
): number {
  const imported = usesLocalCatalog()
    ? store.upsertDocuments(documents, { ...options, notify: false })
    : liveStore.upsertDocuments(documents);
  if (options?.notify !== false) {
    emitDocumentsUpdated();
  }
  return imported;
}

/** Merge synced EU documents into the EU catalog (memory + guest localStorage). */
export function upsertEuDocuments(
  documents: Document[],
  options?: Parameters<typeof upsertEuStoreDocuments>[1],
): number {
  const imported = upsertEuStoreDocuments(documents, {
    ...options,
    notify: false,
  });
  if (options?.notify !== false) {
    emitDocumentsUpdated();
  }
  return imported;
}

/**
 * Restores documents synced in a previous session (persisted in
 * `localStorage` by `store.ts` / `eu/store.ts`) into the local catalog.
 * No-op when the Supabase-backed live store is active (that path hydrates
 * NL + EU via `LiveDataGate` / `ensureHydrated`). Call once, client-side,
 * after mount.
 */
export function hydrateSyncedDocuments(): void {
  if (usesLocalCatalog()) {
    store.hydrateLiveDocumentsFromStorage({ notify: false });
    hydrateEuDocumentsFromStorage({ notify: false });
    emitDocumentsUpdated();
  }
}

/** Builds SearchFilters from a monitor's saved filter rows. */
export function filtersFromMonitor(monitor: Monitor): Partial<SearchFilters> {
  const organisations: Organisation[] = [];
  const documentTypes: DocumentType[] = [];
  const topics: Topic[] = [];
  const politicalParties: string[] = [];
  const politicians: string[] = [];
  const committees: string[] = [];

  for (const filter of monitor.filters) {
    switch (filter.filterType) {
      case "organisation":
        organisations.push(filter.filterValue as Organisation);
        break;
      case "document_type":
        documentTypes.push(filter.filterValue as DocumentType);
        break;
      case "topic":
        topics.push(filter.filterValue as Topic);
        break;
      case "political_party":
        politicalParties.push(filter.filterValue);
        break;
      case "politician":
        politicians.push(filter.filterValue);
        break;
      case "committee":
        committees.push(filter.filterValue);
        break;
    }
  }

  return {
    organisations,
    documentTypes,
    topics,
    politicalParties,
    politicians,
    committees,
    minimumContextScore: monitor.minimumContextScore,
  };
}

export interface DocumentRepository {
  search(
    query: string,
    filters?: Partial<SearchFilters>,
    sort?: SortOption,
  ): SearchResponse;
  getDocuments(): Document[];
  getDocumentById(id: string): Document | undefined;
  getMonitors(): Monitor[];
  getMonitorById(id: string): Monitor | undefined;
  saveMonitor(input: CreateMonitorInput): Monitor;
  updateMonitor(
    id: string,
    patch: Parameters<typeof store.updateMonitor>[1],
  ): Monitor | undefined;
  duplicateMonitor(id: string): Monitor | undefined;
  pauseMonitor(id: string): Monitor | undefined;
  resumeMonitor(id: string): Monitor | undefined;
  deleteMonitor(id: string): boolean;
  getLists(): SavedList[];
  getListById(id: string): SavedList | undefined;
  getListDocuments(listId?: string): ListDocument[];
  createList(name: string, description?: string | null): SavedList;
  addDocumentToList(
    listId: string,
    documentId: string,
    note?: string | null,
  ): ListDocument | undefined;
  removeDocumentFromList(listId: string, documentId: string): boolean;
  updateListDocumentNote(
    listId: string,
    documentId: string,
    note: string | null,
  ): ListDocument | undefined;
  createListShare(
    listId: string,
    sharedWithEmail?: string | null,
  ): ListShare | undefined;
  getListShareByToken(token: string): ListShare | undefined;
  getListSharesForList(listId: string): ListShare[];
  revokeListShare(id: string): boolean;
  getNotifications(): Notification[];
  createNotification(input: CreateNotificationInput): Notification;
  markNotificationRead(id: string): Notification | undefined;
  markAllNotificationsRead(): number;
  getUser(): UserProfile;
  markDocumentRead(documentId: string, isRead?: boolean): Document | undefined;
  markDocumentHidden(
    documentId: string,
    isHidden?: boolean,
  ): Document | undefined;
  submitFeedback(
    documentId: string,
    feedbackType: UserFeedback["feedbackType"],
    comment?: string | null,
    monitorId?: string | null,
  ): UserFeedback;
  buildAnalysisForQuery(
    query: string,
    filters?: Partial<SearchFilters>,
  ): AnalysisData;
}

const demoRepository: DocumentRepository = {
  search(query, filters = {}, sort = "newest") {
    return searchDocuments(store.getDocuments(), query, filters, sort);
  },
  getDocuments: () => store.getDocuments(),
  getDocumentById: (id) => store.getDocumentById(id),
  getMonitors: () => store.getMonitors(),
  getMonitorById: (id) => store.getMonitorById(id),
  saveMonitor: (input) => store.createMonitor(input),
  updateMonitor: (id, patch) => store.updateMonitor(id, patch),
  duplicateMonitor: (id) => store.duplicateMonitor(id),
  pauseMonitor: (id) => store.pauseMonitor(id),
  resumeMonitor: (id) => store.resumeMonitor(id),
  deleteMonitor: (id) => store.deleteMonitor(id),
  getLists: () => store.getLists(),
  getListById: (id) => store.getListById(id),
  getListDocuments: (listId) => store.getListDocuments(listId),
  createList: (name, description) => store.createList(name, description),
  addDocumentToList: (listId, documentId, note) =>
    store.addDocumentToList(listId, documentId, note),
  removeDocumentFromList: (listId, documentId) =>
    store.removeDocumentFromList(listId, documentId),
  updateListDocumentNote: (listId, documentId, note) =>
    store.updateListDocumentNote(listId, documentId, note),
  createListShare: (listId, sharedWithEmail) =>
    store.createListShare(listId, sharedWithEmail),
  getListShareByToken: (token) => store.getListShareByToken(token),
  getListSharesForList: (listId) => store.getListSharesForList(listId),
  revokeListShare: (id) => store.revokeListShare(id),
  getNotifications: () => store.getNotifications(),
  createNotification: (input) => store.createNotification(input),
  markNotificationRead: (id) => store.markNotificationRead(id),
  markAllNotificationsRead: () => store.markAllNotificationsRead(),
  getUser: () => store.getUser(),
  markDocumentRead: (documentId, isRead) =>
    store.markDocumentRead(documentId, isRead),
  markDocumentHidden: (documentId, isHidden) =>
    store.markDocumentHidden(documentId, isHidden),
  submitFeedback: (documentId, feedbackType, comment, monitorId) =>
    store.submitFeedback(documentId, feedbackType, comment, monitorId),
  buildAnalysisForQuery(query, filters = {}) {
    const response = searchDocuments(
      store.getDocuments(),
      query,
      filters,
      "newest",
    );
    return buildAnalysis(response.results, store.getMonitors());
  },
};

/**
 * Live repository backed by Supabase via `live-store`'s hydrated cache (see
 * `LiveDataGate`). List sharing isn't persisted yet (no `bm_list_shares`
 * table) and stays in-memory even in live mode; everything else is real.
 */
const liveRepository: DocumentRepository = {
  search(query, filters = {}, sort = "newest") {
    return searchDocuments(liveStore.getDocuments(), query, filters, sort);
  },
  getDocuments: () => liveStore.getDocuments(),
  getDocumentById: (id) => liveStore.getDocumentById(id),
  getMonitors: () => liveStore.getMonitors(),
  getMonitorById: (id) => liveStore.getMonitorById(id),
  saveMonitor: (input) => liveStore.createMonitor(input),
  updateMonitor: (id, patch) => liveStore.updateMonitor(id, patch),
  duplicateMonitor: (id) => liveStore.duplicateMonitor(id),
  pauseMonitor: (id) => liveStore.pauseMonitor(id),
  resumeMonitor: (id) => liveStore.resumeMonitor(id),
  deleteMonitor: (id) => liveStore.deleteMonitor(id),
  getLists: () => liveStore.getLists(),
  getListById: (id) => liveStore.getListById(id),
  getListDocuments: (listId) => liveStore.getListDocuments(listId),
  createList: (name, description) => liveStore.createList(name, description),
  addDocumentToList: (listId, documentId, note) =>
    liveStore.addDocumentToList(listId, documentId, note),
  removeDocumentFromList: (listId, documentId) =>
    liveStore.removeDocumentFromList(listId, documentId),
  updateListDocumentNote: (listId, documentId, note) =>
    liveStore.updateListDocumentNote(listId, documentId, note),
  createListShare: (listId, sharedWithEmail) =>
    store.createListShare(listId, sharedWithEmail),
  getListShareByToken: (token) => store.getListShareByToken(token),
  getListSharesForList: (listId) => store.getListSharesForList(listId),
  revokeListShare: (id) => store.revokeListShare(id),
  getNotifications: () => liveStore.getNotifications(),
  createNotification: (input) => liveStore.createNotification(input),
  markNotificationRead: (id) => liveStore.markNotificationRead(id),
  markAllNotificationsRead: () => liveStore.markAllNotificationsRead(),
  getUser: () => liveStore.getUser(),
  markDocumentRead: (documentId, isRead) =>
    liveStore.markDocumentRead(documentId, isRead),
  markDocumentHidden: (documentId, isHidden) =>
    liveStore.markDocumentHidden(documentId, isHidden),
  submitFeedback: (documentId, feedbackType, comment, monitorId) =>
    liveStore.submitFeedback(documentId, feedbackType, comment, monitorId),
  buildAnalysisForQuery(query, filters = {}) {
    const response = searchDocuments(
      liveStore.getDocuments(),
      query,
      filters,
      "newest",
    );
    return buildAnalysis(response.results, liveStore.getMonitors());
  },
};

export function getDocumentRepository(): DocumentRepository {
  return usesLocalCatalog() ? demoRepository : liveRepository;
}

/**
 * Optional: relevance-ranked full-text search via the `bm_search_documents`
 * Postgres RPC, searching the *entire* Supabase catalog (not just the cached
 * subset `search()` uses). Prefer `GET /api/search` with ARCHIVE_SEARCH_ENABLED
 * for archive queries. No-op (`[]`) in demo mode or on any failure — the
 * default `search()`/`searchCatalog()` above remains the primary client-cache
 * path used by the dashboard until the UI is switched to the server API.
 */
export async function searchFts(
  query: string,
  minScore = 0,
): Promise<liveStore.FtsMatch[]> {
  if (usesLocalCatalog()) return [];
  return liveStore.searchDocumentsFts(query, minScore);
}

// Convenience delegates
export function search(
  query: string,
  filters?: Partial<SearchFilters>,
  sort?: SortOption,
): SearchResponse {
  return getDocumentRepository().search(query, filters, sort);
}

export function getMonitors(): Monitor[] {
  return getDocumentRepository().getMonitors();
}

export function saveMonitor(input: CreateMonitorInput): Monitor {
  return getDocumentRepository().saveMonitor(input);
}

export function updateMonitor(
  id: string,
  patch: Parameters<typeof store.updateMonitor>[1],
): Monitor | undefined {
  return getDocumentRepository().updateMonitor(id, patch);
}

export function duplicateMonitor(id: string): Monitor | undefined {
  return getDocumentRepository().duplicateMonitor(id);
}

export function pauseMonitor(id: string): Monitor | undefined {
  return getDocumentRepository().pauseMonitor(id);
}

export function resumeMonitor(id: string): Monitor | undefined {
  return getDocumentRepository().resumeMonitor(id);
}

/**
 * Runs a monitor: re-executes its query/filters against the catalog and
 * counts documents published since the last check as "new matches". Creates
 * an in-app notification when new matches are found.
 */
export function runMonitor(id: string): Monitor | undefined {
  const monitor = getDocumentRepository().getMonitorById(id);
  if (!monitor) return undefined;

  const filters = filtersFromMonitor(monitor);
  const response = search(monitor.query, filters, "newest");
  const sinceIso = monitor.lastCheckedAt ?? monitor.createdAt;
  const newMatches = response.results.filter(
    (result) => result.document.publishedAt > sinceIso,
  );

  const updated = updateMonitor(id, {
    lastCheckedAt: new Date().toISOString(),
    newMatchCount: newMatches.length,
  });

  if (newMatches.length > 0) {
    createNotification({
      monitorId: id,
      type: "monitor_match",
      title: `Nieuwe match${newMatches.length > 1 ? "es" : ""}: ${monitor.name}`,
      message: `Er ${newMatches.length === 1 ? "is" : "zijn"} ${newMatches.length} nieuw${
        newMatches.length === 1 ? "" : "e"
      } document(en) gevonden voor monitor "${monitor.name}".`,
    });
  }

  return updated;
}

export function deleteMonitor(id: string): boolean {
  return getDocumentRepository().deleteMonitor(id);
}

export function getLists(): SavedList[] {
  return getDocumentRepository().getLists();
}

export function getListById(id: string): SavedList | undefined {
  return getDocumentRepository().getListById(id);
}

export function createListShare(
  listId: string,
  sharedWithEmail?: string | null,
): ListShare | undefined {
  return getDocumentRepository().createListShare(listId, sharedWithEmail);
}

export function getListShareByToken(token: string): ListShare | undefined {
  return getDocumentRepository().getListShareByToken(token);
}

export function getListSharesForList(listId: string): ListShare[] {
  return getDocumentRepository().getListSharesForList(listId);
}

export function revokeListShare(id: string): boolean {
  return getDocumentRepository().revokeListShare(id);
}

export function getListDocuments(listId?: string): ListDocument[] {
  return getDocumentRepository().getListDocuments(listId);
}

export function getDocuments(): Document[] {
  return getDocumentRepository().getDocuments();
}

export function getDocumentById(id: string): Document | undefined {
  return getDocumentRepository().getDocumentById(id);
}

/**
 * Resolves a document by id across *both* monitoring areas — the NL
 * catalog (demo/live) and the always-on EU demo catalog. Used anywhere a
 * document might be either area (lists, the shared `/documents/[id]` page)
 * so EU documents added to a list or opened directly still resolve.
 */
export function getAnyDocumentById(id: string): Document | undefined {
  return getDocumentById(id) ?? getEuDocumentById(id);
}

export function getNotifications(): Notification[] {
  return getDocumentRepository().getNotifications();
}

export function listNotifications(): Notification[] {
  return getNotifications();
}

export function createNotification(input: CreateNotificationInput): Notification {
  return getDocumentRepository().createNotification(input);
}

export function markNotificationRead(id: string): Notification | undefined {
  return getDocumentRepository().markNotificationRead(id);
}

export function markAllNotificationsRead(): number {
  return getDocumentRepository().markAllNotificationsRead();
}

export function getUser(): UserProfile {
  return getDocumentRepository().getUser();
}

export function getCurrentUser(): UserProfile {
  return getUser();
}

export function createList(
  name: string,
  description?: string | null,
): SavedList {
  return getDocumentRepository().createList(name, description);
}

export function addDocumentToList(
  listId: string,
  documentId: string,
  note?: string | null,
): ListDocument | undefined {
  return getDocumentRepository().addDocumentToList(listId, documentId, note);
}

export function removeDocumentFromList(
  listId: string,
  documentId: string,
): boolean {
  return getDocumentRepository().removeDocumentFromList(listId, documentId);
}

export function markDocumentRead(
  documentId: string,
  isRead?: boolean,
): Document | undefined {
  return getDocumentRepository().markDocumentRead(documentId, isRead);
}

export function markDocumentHidden(
  documentId: string,
  isHidden?: boolean,
): Document | undefined {
  return getDocumentRepository().markDocumentHidden(documentId, isHidden);
}

export function submitFeedback(
  documentId: string,
  feedbackType: UserFeedback["feedbackType"],
  comment?: string | null,
  monitorId?: string | null,
): UserFeedback {
  return getDocumentRepository().submitFeedback(
    documentId,
    feedbackType,
    comment,
    monitorId,
  );
}

export function getAnalysis(
  query: string,
  filters?: Partial<SearchFilters>,
): AnalysisData {
  return getDocumentRepository().buildAnalysisForQuery(query, filters);
}

/** Aliases used by UI pages */
export function getAllDocuments(): Document[] {
  return getDocuments();
}

export function getDocument(id: string): Document | undefined {
  return getAnyDocumentById(id);
}

export function searchCatalog(
  query: string,
  filters?: Partial<SearchFilters>,
  sort?: SortOption,
): SearchResponse {
  return search(query, filters, sort);
}

export function listMonitors(): Monitor[] {
  return getMonitors();
}

export function listLists(): SavedList[] {
  return getLists();
}

export function listListDocuments(listId?: string): ListDocument[] {
  return getListDocuments(listId);
}

export function updateListNote(
  listId: string,
  documentId: string,
  note: string | null,
): ListDocument | undefined {
  return getDocumentRepository().updateListDocumentNote(
    listId,
    documentId,
    note,
  );
}

