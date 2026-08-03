"use client";

/**
 * Shadow client-side cache backed by Supabase, mirroring the shape/API of
 * `src/lib/data/store.ts` (the demo store) so that existing synchronous UI
 * call sites (dashboard, lists, monitors, navbar, ...) keep working unchanged
 * in live mode. Reads are served from this cache; writes update the cache
 * immediately (optimistic) and persist to Supabase in the background.
 *
 * `ensureHydrated()` populates the cache once per session and is awaited by
 * `LiveDataGate` (via React's `use()`) before any of these pages mount, so
 * by the time components call the getters below the cache already has data.
 */
import { createClient } from "@/lib/supabase/client";
import {
  mapDocumentRow,
  mapListDocumentRow,
  mapListRow,
  mapMonitorRow,
  mapNotificationRow,
  mapProfileRow,
  type BmDocumentRow,
  type BmDocumentStateRow,
  type BmListDocumentRow,
  type BmListRow,
  type BmMonitorRow,
  type BmNotificationRow,
  type BmProfileRow,
} from "@/lib/supabase/mappers";
import {
  ensureEuHydratedFromSupabase,
  invalidateEuSupabaseHydration,
} from "@/lib/eu/store";
import type {
  Document,
  ListDocument,
  Monitor,
  MonitorFilter,
  Notification,
  NotificationChannel,
  NotificationFrequency,
  SavedList,
  UserFeedback,
  UserProfile,
} from "@/lib/types";

interface LiveState {
  documents: Document[];
  monitors: Monitor[];
  lists: SavedList[];
  listDocuments: ListDocument[];
  notifications: Notification[];
  user: UserProfile;
  feedback: UserFeedback[];
}

const GUEST_USER: UserProfile = {
  id: "",
  fullName: "Gast",
  email: "",
  organisation: null,
  createdAt: new Date().toISOString(),
};

function emptyState(): LiveState {
  return {
    documents: [],
    monitors: [],
    lists: [],
    listDocuments: [],
    notifications: [],
    user: GUEST_USER,
    feedback: [],
  };
}

let state: LiveState = emptyState();
let currentUserId: string | null = null;
let authenticated = false;
let hydrationPromise: Promise<void> | null = null;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function logFailure(label: string, error: unknown): void {
  console.error(`[live-store] ${label} failed:`, error);
}

/** Runs a Supabase mutation in the background; never throws into the caller. */
function persist(label: string, run: () => PromiseLike<{ error: unknown }>) {
  Promise.resolve(run())
    .then((res) => {
      if (res?.error) logFailure(label, res.error);
    })
    .catch((err) => logFailure(label, err));
}

async function safeQuery<T>(
  label: string,
  run: () => PromiseLike<{ data: T | null; error: unknown }>,
  fallback: T,
): Promise<T> {
  try {
    const { data, error } = await run();
    if (error) {
      logFailure(label, error);
      return fallback;
    }
    return data ?? fallback;
  } catch (err) {
    logFailure(label, err);
    return fallback;
  }
}

export function isAuthenticated(): boolean {
  return authenticated;
}

export function ensureHydrated(): Promise<void> {
  if (!hydrationPromise) {
    hydrationPromise = hydrate();
  }
  return hydrationPromise;
}

/** Forces a fresh hydration on the next `ensureHydrated()` call. */
export function invalidateLiveStore(): void {
  hydrationPromise = null;
  state = emptyState();
  authenticated = false;
  currentUserId = null;
  invalidateEuSupabaseHydration();
}

async function hydrate(): Promise<void> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      state = emptyState();
      authenticated = false;
      currentUserId = null;
      return;
    }

    authenticated = true;
    currentUserId = user.id;

    const [documentRows, stateRows, monitorRows, listRows, listDocRows, notificationRows, profileRow] =
      await Promise.all([
        safeQuery<BmDocumentRow[]>(
          "load documents",
          () =>
            supabase
              .from("bm_documents")
              .select("*, bm_document_topics(topic)")
              // Filter server-side so the 3000-row window is not dominated by EU rows.
              // Requires migration 002 (`monitoring_area`); without it this query fails
              // and safeQuery returns [] — empty UI + sync CTA surface the setup gap.
              .eq("monitoring_area", "NL")
              .order("published_at", { ascending: false })
              .limit(3000) as unknown as PromiseLike<{
              data: BmDocumentRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmDocumentStateRow[]>(
          "load document state",
          () =>
            supabase
              .from("bm_document_state")
              .select("document_id,is_read,is_hidden") as unknown as PromiseLike<{
              data: BmDocumentStateRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmMonitorRow[]>(
          "load monitors",
          () =>
            supabase
              .from("bm_monitors")
              .select("*, bm_monitor_filters(*)")
              .order("created_at", { ascending: false }) as unknown as PromiseLike<{
              data: BmMonitorRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmListRow[]>(
          "load lists",
          () =>
            supabase
              .from("bm_lists")
              .select("*")
              .order("created_at", { ascending: false }) as unknown as PromiseLike<{
              data: BmListRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmListDocumentRow[]>(
          "load list documents",
          () =>
            supabase.from("bm_list_documents").select("*") as unknown as PromiseLike<{
              data: BmListDocumentRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmNotificationRow[]>(
          "load notifications",
          () =>
            supabase
              .from("bm_notifications")
              .select("*")
              .order("created_at", { ascending: false }) as unknown as PromiseLike<{
              data: BmNotificationRow[] | null;
              error: unknown;
            }>,
          [],
        ),
        safeQuery<BmProfileRow | null>(
          "load profile",
          () =>
            supabase
              .from("bm_profiles")
              .select("*")
              .eq("id", user.id)
              .maybeSingle() as unknown as PromiseLike<{
              data: BmProfileRow | null;
              error: unknown;
            }>,
          null,
        ),
      ]);

    const stateByDoc = new Map(stateRows.map((row) => [row.document_id, row]));
    const documents = documentRows
      .map((row) => mapDocumentRow(row, stateByDoc.get(row.id)))
      .filter((doc) => (doc.monitoringArea ?? "NL") === "NL");

    const countByList = new Map<string, number>();
    for (const row of listDocRows) {
      countByList.set(row.list_id, (countByList.get(row.list_id) ?? 0) + 1);
    }
    const lists = listRows.map((row) =>
      mapListRow({ ...row, document_count: countByList.get(row.id) ?? 0 }),
    );

    state = {
      documents,
      monitors: monitorRows.map(mapMonitorRow),
      lists,
      listDocuments: listDocRows.map(mapListDocumentRow),
      notifications: notificationRows.map(mapNotificationRow),
      user: mapProfileRow(profileRow, user.email ?? "", user.id),
      feedback: [],
    };

    await ensureEuHydratedFromSupabase();
  } catch (err) {
    logFailure("hydrate", err);
    state = emptyState();
    authenticated = false;
    currentUserId = null;
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Writes (optimistic cache update + fire-and-forget Supabase persistence)
// ---------------------------------------------------------------------------

export interface CreateMonitorInput {
  name: string;
  query: string;
  minimumContextScore?: number;
  notificationFrequency?: NotificationFrequency;
  notificationChannel?: NotificationChannel;
  notificationEmail?: string | null;
  filters?: Omit<MonitorFilter, "id" | "monitorId">[];
}

function recountList(listId: string): void {
  const list = state.lists.find((l) => l.id === listId);
  if (!list) return;
  list.documentCount = state.listDocuments.filter(
    (ld) => ld.listId === listId,
  ).length;
}

export function createMonitor(input: CreateMonitorInput): Monitor {
  const supabase = createClient();
  const id = newId();
  const timestamp = nowIso();
  const filters: MonitorFilter[] = (input.filters ?? []).map((f, i) => ({
    id: `${id}-f-${i}`,
    monitorId: id,
    filterType: f.filterType,
    filterValue: f.filterValue,
  }));

  const monitor: Monitor = {
    id,
    userId: currentUserId ?? "",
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

  persist("createMonitor", async () => {
    const { error } = await supabase.from("bm_monitors").insert({
      id: monitor.id,
      user_id: monitor.userId,
      name: monitor.name,
      query: monitor.query,
      minimum_context_score: monitor.minimumContextScore,
      notification_frequency: monitor.notificationFrequency,
      notification_channel: monitor.notificationChannel,
      notification_email: monitor.notificationEmail,
      is_active: monitor.isActive,
      new_match_count: monitor.newMatchCount,
    });
    if (error) return { error };
    if (filters.length > 0) {
      return supabase.from("bm_monitor_filters").insert(
        filters.map((f) => ({
          monitor_id: monitor.id,
          filter_type: f.filterType,
          filter_value: f.filterValue,
        })),
      );
    }
    return { error: null };
  });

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

  const supabase = createClient();
  persist("updateMonitor", async () => {
    const { error } = await supabase
      .from("bm_monitors")
      .update({
        name: monitor.name,
        query: monitor.query,
        minimum_context_score: monitor.minimumContextScore,
        notification_frequency: monitor.notificationFrequency,
        notification_channel: monitor.notificationChannel,
        notification_email: monitor.notificationEmail,
        is_active: monitor.isActive,
        new_match_count: monitor.newMatchCount,
        last_checked_at: monitor.lastCheckedAt,
      })
      .eq("id", id);
    if (error || !patch.filters) return { error };

    await supabase.from("bm_monitor_filters").delete().eq("monitor_id", id);
    if (patch.filters.length === 0) return { error: null };
    return supabase.from("bm_monitor_filters").insert(
      patch.filters.map((f) => ({
        monitor_id: id,
        filter_type: f.filterType,
        filter_value: f.filterValue,
      })),
    );
  });

  return monitor;
}

export function duplicateMonitor(id: string): Monitor | undefined {
  const source = state.monitors.find((m) => m.id === id);
  if (!source) return undefined;
  const newMonitorId = newId();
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

  const supabase = createClient();
  persist("duplicateMonitor", async () => {
    const { error } = await supabase.from("bm_monitors").insert({
      id: copy.id,
      user_id: copy.userId,
      name: copy.name,
      query: copy.query,
      minimum_context_score: copy.minimumContextScore,
      notification_frequency: copy.notificationFrequency,
      notification_channel: copy.notificationChannel,
      notification_email: copy.notificationEmail,
      is_active: copy.isActive,
      new_match_count: copy.newMatchCount,
    });
    if (error || copy.filters.length === 0) return { error };
    return supabase.from("bm_monitor_filters").insert(
      copy.filters.map((f) => ({
        monitor_id: copy.id,
        filter_type: f.filterType,
        filter_value: f.filterValue,
      })),
    );
  });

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
  const removed = state.monitors.length < before;
  if (removed) {
    const supabase = createClient();
    persist("deleteMonitor", () =>
      supabase.from("bm_monitors").delete().eq("id", id),
    );
  }
  return removed;
}

export function createList(name: string, description?: string | null): SavedList {
  const list: SavedList = {
    id: newId(),
    userId: currentUserId ?? "",
    name,
    description: description ?? null,
    createdAt: nowIso(),
    documentCount: 0,
  };
  state.lists = [list, ...state.lists];

  const supabase = createClient();
  persist("createList", () =>
    supabase.from("bm_lists").insert({
      id: list.id,
      user_id: list.userId,
      name: list.name,
      description: list.description,
    }),
  );

  return list;
}

export function addDocumentToList(
  listId: string,
  documentId: string,
  note?: string | null,
): ListDocument | undefined {
  const list = state.lists.find((l) => l.id === listId);
  // Note: does not require `documentId` to exist in the live NL catalog —
  // lists can also hold EU demo documents (a separate, always-in-memory
  // store); see `getAnyDocumentById()` in `@/lib/data/repository`.
  if (!list) return undefined;

  const supabase = createClient();
  const existing = state.listDocuments.find(
    (ld) => ld.listId === listId && ld.documentId === documentId,
  );
  if (existing) {
    if (note !== undefined) existing.note = note;
    persist("addDocumentToList(update note)", () =>
      supabase
        .from("bm_list_documents")
        .update({ note: existing.note })
        .eq("id", existing.id),
    );
    return existing;
  }

  const entry: ListDocument = {
    id: newId(),
    listId,
    documentId,
    note: note ?? null,
    createdAt: nowIso(),
  };
  state.listDocuments = [...state.listDocuments, entry];
  recountList(listId);

  persist("addDocumentToList", () =>
    supabase.from("bm_list_documents").insert({
      id: entry.id,
      list_id: entry.listId,
      document_id: entry.documentId,
      note: entry.note,
    }),
  );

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
  const removed = state.listDocuments.length < before;
  if (removed) {
    recountList(listId);
    const supabase = createClient();
    persist("removeDocumentFromList", () =>
      supabase
        .from("bm_list_documents")
        .delete()
        .eq("list_id", listId)
        .eq("document_id", documentId),
    );
  }
  return removed;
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

  const supabase = createClient();
  persist("updateListDocumentNote", () =>
    supabase.from("bm_list_documents").update({ note }).eq("id", entry.id),
  );

  return entry;
}

function upsertDocumentState(documentId: string): void {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc || !currentUserId) return;
  const supabase = createClient();
  persist("upsertDocumentState", () =>
    supabase.from("bm_document_state").upsert(
      {
        user_id: currentUserId,
        document_id: documentId,
        is_read: doc.isRead ?? false,
        is_hidden: doc.isHidden ?? false,
      },
      { onConflict: "user_id,document_id" },
    ),
  );
}

export function markDocumentRead(
  documentId: string,
  isRead = true,
): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isRead = isRead;
  upsertDocumentState(documentId);
  return doc;
}

export function markDocumentHidden(
  documentId: string,
  isHidden = true,
): Document | undefined {
  const doc = state.documents.find((d) => d.id === documentId);
  if (!doc) return undefined;
  doc.isHidden = isHidden;
  upsertDocumentState(documentId);
  return doc;
}

export function submitFeedback(
  documentId: string,
  feedbackType: UserFeedback["feedbackType"],
  comment?: string | null,
  monitorId?: string | null,
): UserFeedback {
  const entry: UserFeedback = {
    id: newId(),
    userId: currentUserId ?? "",
    documentId,
    monitorId: monitorId ?? null,
    feedbackType,
    comment: comment ?? null,
    createdAt: nowIso(),
  };
  state.feedback = [entry, ...state.feedback];

  const supabase = createClient();
  persist("submitFeedback", () =>
    supabase.from("bm_user_feedback").insert({
      id: entry.id,
      user_id: entry.userId,
      document_id: entry.documentId,
      monitor_id: entry.monitorId,
      feedback_type: entry.feedbackType,
      comment: entry.comment,
    }),
  );

  return entry;
}

export interface CreateNotificationInput {
  monitorId?: string | null;
  type: Notification["type"];
  title: string;
  message: string;
}

export function createNotification(
  input: CreateNotificationInput,
): Notification {
  const notification: Notification = {
    id: newId(),
    userId: currentUserId ?? "",
    monitorId: input.monitorId ?? null,
    type: input.type,
    title: input.title,
    message: input.message,
    status: "unread",
    sentAt: nowIso(),
    createdAt: nowIso(),
  };
  state.notifications = [notification, ...state.notifications];

  const supabase = createClient();
  persist("createNotification", () =>
    supabase.from("bm_notifications").insert({
      id: notification.id,
      user_id: notification.userId,
      monitor_id: notification.monitorId,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      status: notification.status,
      sent_at: notification.sentAt,
    }),
  );

  return notification;
}

export function markNotificationRead(id: string): Notification | undefined {
  const notification = state.notifications.find((n) => n.id === id);
  if (!notification) return undefined;
  notification.status = "read";
  const supabase = createClient();
  persist("markNotificationRead", () =>
    supabase.from("bm_notifications").update({ status: "read" }).eq("id", id),
  );
  return notification;
}

export function markAllNotificationsRead(): number {
  const unread = state.notifications.filter((n) => n.status === "unread");
  for (const n of unread) {
    n.status = "read";
  }
  if (unread.length > 0 && currentUserId) {
    const supabase = createClient();
    persist("markAllNotificationsRead", () =>
      supabase
        .from("bm_notifications")
        .update({ status: "read" })
        .eq("user_id", currentUserId)
        .eq("status", "unread"),
    );
  }
  return unread.length;
}

// ---------------------------------------------------------------------------
// Optional server-side full-text search (Postgres `websearch_to_tsquery`)
// ---------------------------------------------------------------------------

export interface FtsMatch {
  documentId: string;
  rank: number;
}

/**
 * Calls the `bm_search_documents` RPC (see `supabase/migrations/001_initial.sql`)
 * for relevance-ranked full-text search across the *entire* Supabase catalog,
 * not just the ~3000 most recent documents kept in the client cache. The
 * hydrated cache is what powers `getDocuments()`/filters/facets today, so this
 * is an additive capability: callers can cross-reference `documentId`s
 * against `getDocuments()`, or use it to widen results beyond the local
 * cache. Returns `[]` on any failure (e.g. demo mode, not authenticated,
 * migration not applied yet) instead of throwing.
 */
export async function searchDocumentsFts(
  query: string,
  minScore = 0,
): Promise<FtsMatch[]> {
  if (!query.trim()) return [];
  try {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("bm_search_documents", {
      search_query: query,
      min_score: minScore,
    });
    if (error) {
      logFailure("searchDocumentsFts", error);
      return [];
    }
    return ((data ?? []) as Array<{ id: string; rank: number }>).map(
      (row) => ({ documentId: row.id, rank: row.rank }),
    );
  } catch (err) {
    logFailure("searchDocumentsFts", err);
    return [];
  }
}

/**
 * Reflects already-persisted documents (the `/api/sources/sync` route writes
 * to Supabase server-side) into the local cache so the UI updates instantly
 * without a full re-hydration.
 */
export function upsertDocuments(documents: Document[]): number {
  let imported = 0;
  for (const incoming of documents) {
    const index = state.documents.findIndex((doc) => doc.id === incoming.id);
    if (index >= 0) {
      state.documents[index] = { ...state.documents[index], ...incoming };
    } else {
      state.documents = [incoming, ...state.documents];
      imported += 1;
    }
  }
  return imported;
}
