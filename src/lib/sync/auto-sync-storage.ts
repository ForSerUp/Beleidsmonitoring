const LAST_AUTO_SYNC_KEY = "bm:last-auto-sync-at";
const AUTO_SYNC_ERRORS_KEY = "bm:auto-sync-errors";

export interface AutoSyncErrorEntry {
  area: "NL" | "EU";
  sourceId: string;
  message: string;
  at: string;
}

export function getLastAutoSyncAt(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LAST_AUTO_SYNC_KEY);
  } catch {
    return null;
  }
}

export function setLastAutoSyncAt(iso: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_AUTO_SYNC_KEY, iso);
    window.dispatchEvent(new Event("bm:auto-sync-updated"));
  } catch {
    // Storage unavailable — sync still ran for this session.
  }
}

export function getAutoSyncErrors(): AutoSyncErrorEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AUTO_SYNC_ERRORS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AutoSyncErrorEntry[]) : [];
  } catch {
    return [];
  }
}

export function setAutoSyncErrors(errors: AutoSyncErrorEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    if (errors.length === 0) {
      window.localStorage.removeItem(AUTO_SYNC_ERRORS_KEY);
    } else {
      window.localStorage.setItem(AUTO_SYNC_ERRORS_KEY, JSON.stringify(errors));
    }
    window.dispatchEvent(new Event("bm:auto-sync-updated"));
  } catch {
    // Ignore storage failures.
  }
}
