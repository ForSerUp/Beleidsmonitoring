import { cloneGuestData, cloneSeedData, type SeedSnapshot } from "@/lib/data/seed";
import { isGuestLiveMode } from "@/lib/supabase/config";
import type {
  Document,
  ListDocument,
  ListShare,
  Monitor,
  MonitorFilter,
  Notification,
  NotificationChannel,
  NotificationFrequency,
  SavedList,
  UserFeedback,
  UserProfile,
} from "@/lib/types";

let state: SeedSnapshot = isGuestLiveMode()
  ? cloneGuestData()
  : cloneSeedData();
/** Share links live outside the seed snapshot — not part of the demo dataset. */
let listShares: ListShare[] = [];

/**
 * Documents imported via `/admin/sources` (real government APIs) are cached
 * in `localStorage` so a hybrid setup — local/demo session, no Supabase Auth
 * — keeps its synced catalog across page reloads. Only non-seed documents
 * (`source !== "demo"`) are persisted; the seed dataset is always re-cloned
 * fresh from code. Server-side (Node) has no `window`, so this is a no-op
 * there and only ever affects the browser's own in-memory store.
 */
const LIVE_DOCS_STORAGE_KEY = "bm:live-documents";
let liveDocsHydratedFromStorage = false;

function notifyDocumentsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("bm:documents-updated"));
  }
}

function readPersistedLiveDocuments(): Document[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LIVE_DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Document[]) : [];
  } catch {
    return [];
  }
}

function writePersistedLiveDocuments(): void {
  if (typeof window === "undefined") return;
  try {
    const liveDocuments = state.documents.filter((doc) => doc.source !== "demo");
    window.localStorage.setItem(
      LIVE_DOCS_STORAGE_KEY,
      JSON.stringify(liveDocuments),
    );
  } catch {
    // Storage full/unavailable — synced documents still work for this tab.
  }
}

/**
 * Merges previously-synced live documents (persisted in `localStorage`) back
 * into the in-memory catalog. Call once, client-side, after initial mount —
 * never at module scope — so the server-rendered/first-paint markup (no
 * `window`) matches the client and React doesn't report a hydration
 * mismatch. Safe to call multiple times; only runs once per session.
 * Does not rewrite `localStorage` (the blob we just read).
 */
export function hydrateLiveDocumentsFromStorage(
  options?: { notify?: boolean },
): void {
  if (liveDocsHydratedFromStorage || typeof window === "undefined") return;
  liveDocsHydratedFromStorage = true;
  const persisted = readPersistedLiveDocuments();
  if (persisted.length === 0) return;
  upsertDocuments(persisted, {
    persist: false,
    notify: options?.notify !== false,
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function recountList(listId: string): void {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) return;
  list.documentCount = state.listDocuments.filter(
    (ld) => ld.listId === listId,
  ).length;
}

export function resetStore(): void {
  state = cloneSeedData();
  listShares = [];
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LIVE_DOCS_STORAGE_KEY);
  }
  notifyDocumentsChanged();
}

export function getDocuments(): Document[] {
  return state.documents;
}

export function getDocumentById(id: string): Document | undefined {
  return state.documents.find((d) => d.id === id);
}

export function getMonitors(): Monitor[] {
  return state.monitors;
}

export function getMonitorById(id: string): Monitor | undefined {
  return state.monitors.find((m) => m.id === id);
}

export function getLists(): SavedList[] {
  return state.lists;
}

export function getListById(id: string): SavedList | undefined {
  return state.lists.find((l) => l.id === id);
}

export function getListDocuments(listId?: string): ListDocument[] {
  if (!listId) return state.listDocuments;
  return state.listDocuments.filter((ld) => ld.listId === listId);
}

export function getNotifications(): Notification[] {
  return state.notifications;
}

export function getUser(): UserProfile {
  return state.user;
}

export function getFeedback(): UserFeedback[] {
  return state.feedback;
}

export interface CreateMonitorInput {
  name: string;
  query: string;
  minimumContextScore?: number;
  notificationFrequency?: NotificationFrequency;
  notificationChannel?: NotificationChannel;
  notificationEmail?: string | null;
  filters?: Omit<MonitorFilter, "id" | "monitorId">[];
}

export function createMonitor(input: CreateMonitorInput): Monitor {
  const id = newId("mon");
  const timestamp = nowIso();
  const filters: MonitorFilter[] = (input.filters ?? []).map((f, i) => ({
    id: `${id}-f-${i}`,
    monitorId: id,
    filterType: f.filterType,
    filterValue: f.filterValue,
  }));

  const monitor: Monitor = {
    id,
    userId: state.user.id,
    name: input.name,
    query: input.query,
    minimumContextScore: input.minimumContextScore ?? 40,
    notificationFrequency: input.notificationFrequency ?? "daily",
    notificationChannel: input.notificationChannel ?? "both",
    notificationEmail: input.notificationEmail ?? state.user.email,
    isActive: true,
    lastCheckedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    filters,
    newMatchCount: 0,
  };
  state.monitors = [monitor, ...state.monitors];
  return monitor;
}

export function updateMonitor(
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
    >
  >,
): Monitor | undefined {
  const monitor = state.monitors.find((m) => m.id === id);
  if (!monitor) return undefined;
  Object.assign(monitor, patch, { updatedAt: nowIso() });
  return monitor;
}

export function duplicateMonitor(id: string): Monitor | undefined {
  const source = state.monitors.find((m) => m.id === id);
  if (!source) return undefined;
  const newMonitorId = newId("mon");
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

export function pauseMonitor(id: string): Monitor | undefined {
  return updateMonitor(id, { isActive: false });
}

export function resumeMonitor(id: string): Monitor | undefined {
  return updateMonitor(id, { isActive: true });
}

export function deleteMonitor(id: string): boolean {
  const before = state.monitors.length;
  state.monitors = state.monitors.filter((m) => m.id !== id);
  return state.monitors.length < before;
}

export function createList(name: string, description?: string | null): SavedList {
  const list: SavedList = {
    id: newId("list"),
    userId: state.user.id,
    name,
    description: description ?? null,
    createdAt: nowIso(),
    documentCount: 0,
  };
  state.lists = [list, ...state.lists];
  return list;
}

export function addDocumentToList(
  listId: string,
  documentId: string,
  note?: string | null,
): ListDocument | undefined {
  const list = state.lists.find((l) => l.id === listId);
  // Note: intentionally does not require `documentId` to exist in the NL
  // catalog — lists are shared across monitoring areas (NL + EU), and EU
  // documents live in a separate store (`@/lib/eu/store`). Existence is
  // resolved lazily when the list is rendered (`getAnyDocumentById`).
  if (!list) return undefined;

  const existing = state.listDocuments.find(
    (ld) => ld.listId === listId && ld.documentId === documentId,
  );
  if (existing) {
    if (note !== undefined) existing.note = note;
    return existing;
  }

  const entry: ListDocument = {
    id: newId("ld"),
    listId,
    documentId,
    note: note ?? null,
    createdAt: nowIso(),
  };
  state.listDocuments = [...state.listDocuments, entry];
  recountList(listId);
  return entry;
}

export function removeDocumentFromList(
  listId: string,
  documentId: string,
): boolean {
  const before = state.listDocuments.length;
  state.listDocuments = state.listDocuments.filter(
    (ld) => !(ld.listId === listId && ld.documentId === documentId),
  );
  if (state.listDocuments.length < before) {
    recountList(listId);
    return true;
  }
  return false;
}

export function updateListDocumentNote(
  listId: string,
  documentId: string,
  note: string | null,
): ListDocument | undefined {
  const entry = state.listDocuments.find(
    (ld) => ld.listId === listId && ld.documentId === documentId,
  );
  if (!entry) return undefined;
  entry.note = note;
  return entry;
}

export function markDocumentRead(documentId: string, isRead = true): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isRead = isRead;
  return doc;
}

export function markDocumentHidden(
  documentId: string,
  isHidden = true,
): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isHidden = isHidden;
  return doc;
}

export function submitFeedback(
  documentId: string,
  feedbackType: UserFeedback["feedbackType"],
  comment?: string | null,
  monitorId?: string | null,
): UserFeedback {
  const entry: UserFeedback = {
    id: newId("fb"),
    userId: state.user.id,
    documentId,
    monitorId: monitorId ?? null,
    feedbackType,
    comment: comment ?? null,
    createdAt: nowIso(),
  };
  state.feedback = [entry, ...state.feedback];
  return entry;
}

export function markNotificationRead(id: string): Notification | undefined {
  const n = state.notifications.find((x) => x.id === id);
  if (!n) return undefined;
  n.status = "read";
  return n;
}

export function markAllNotificationsRead(): number {
  let count = 0;
  for (const n of state.notifications) {
    if (n.status === "unread") {
      n.status = "read";
      count += 1;
    }
  }
  return count;
}

export interface CreateNotificationInput {
  monitorId?: string | null;
  type: Notification["type"];
  title: string;
  message: string;
}

export function createNotification(input: CreateNotificationInput): Notification {
  const notification: Notification = {
    id: newId("notif"),
    userId: state.user.id,
    monitorId: input.monitorId ?? null,
    type: input.type,
    title: input.title,
    message: input.message,
    status: "unread",
    sentAt: nowIso(),
    createdAt: nowIso(),
  };
  state.notifications = [notification, ...state.notifications];
  return notification;
}

function newToken(): string {
  return (
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 6)
  );
}

export function createListShare(
  listId: string,
  sharedWithEmail?: string | null,
): ListShare | undefined {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) return undefined;
  const share: ListShare = {
    id: newId("share"),
    listId,
    token: newToken(),
    createdAt: nowIso(),
    createdBy: state.user.id,
    sharedWithEmail: sharedWithEmail ?? null,
  };
  listShares = [share, ...listShares];
  return share;
}

export function getListShareByToken(token: string): ListShare | undefined {
  return listShares.find((s) => s.token === token);
}

export function getListSharesForList(listId: string): ListShare[] {
  return listShares.filter((s) => s.listId === listId);
}

export function revokeListShare(id: string): boolean {
  const before = listShares.length;
  listShares = listShares.filter((s) => s.id !== id);
  return listShares.length < before;
}

export interface UpsertDocumentsOptions {
  /** Write guest catalog to localStorage (default true). */
  persist?: boolean;
  /** Emit `bm:documents-updated` (default true). */
  notify?: boolean;
}

/** Merge live documents into the in-memory catalog (by id). O(n) via Map. */
export function upsertDocuments(
  documents: Document[],
  options?: UpsertDocumentsOptions,
): number {
  if (documents.length === 0) return 0;

  const persist = options?.persist !== false;
  const notify = options?.notify !== false;

  const byId = new Map(state.documents.map((doc) => [doc.id, doc]));
  let imported = 0;
  const brandNewIds: string[] = [];

  for (const incoming of documents) {
    const existing = byId.get(incoming.id);
    if (existing) {
      byId.set(incoming.id, { ...existing, ...incoming });
    } else {
      byId.set(incoming.id, incoming);
      brandNewIds.push(incoming.id);
      imported += 1;
    }
  }

  state.documents = [
    ...brandNewIds.map((id) => byId.get(id)!),
    ...state.documents.map((doc) => byId.get(doc.id)!),
  ];

  if (persist) writePersistedLiveDocuments();
  if (notify) notifyDocumentsChanged();
  return imported;
}

export function countDocumentsBySource(source: Document["source"]): number {
  return state.documents.filter((doc) => doc.source === source).length;
}
