"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  getAutoSyncErrors,
  getLastAutoSyncAt,
} from "@/lib/sync/auto-sync-storage";
import {
  markCatalogRestoredIfNeeded,
  runAutoSync,
  shouldAutoSync,
  type AutoSyncPhase,
  type AutoSyncRunResult,
} from "@/lib/sync/auto-sync";
import {
  getSyncCheckIntervalMs,
  isAutoSyncEnabled,
} from "@/lib/sync/config";
import { hydrateSyncedDocuments } from "@/lib/data/repository";

export type AutoSyncStatus = "idle" | "syncing" | "done" | "error";

interface AutoSyncContextValue {
  status: AutoSyncStatus;
  phase: AutoSyncPhase | null;
  lastAutoSyncAt: string | null;
  lastResult: AutoSyncRunResult | null;
  triggerSync: () => Promise<AutoSyncRunResult | null>;
}

const AutoSyncContext = createContext<AutoSyncContextValue | null>(null);

export function useAutoSync(): AutoSyncContextValue {
  const ctx = useContext(AutoSyncContext);
  if (!ctx) {
    throw new Error("useAutoSync must be used within AutoSyncProvider");
  }
  return ctx;
}

/** Optional hook — returns null outside the provider (e.g. auth routes). */
export function useAutoSyncOptional(): AutoSyncContextValue | null {
  return useContext(AutoSyncContext);
}

function isAuthRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/forgot-password")
  );
}

export function AutoSyncProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<AutoSyncStatus>("idle");
  const [phase, setPhase] = useState<AutoSyncPhase | null>(null);
  const [lastAutoSyncAt, setLastAutoSyncAtState] = useState<string | null>(
    null,
  );
  const [lastResult, setLastResult] = useState<AutoSyncRunResult | null>(null);
  const startedRef = useRef(false);
  const syncingRef = useRef(false);

  const refreshMeta = useCallback(() => {
    setLastAutoSyncAtState(getLastAutoSyncAt());
  }, []);

  const triggerSync = useCallback(async (): Promise<AutoSyncRunResult | null> => {
    if (syncingRef.current || !isAutoSyncEnabled()) return null;
    syncingRef.current = true;
    setStatus("syncing");
    setPhase("NL");

    try {
      const result = await runAutoSync(({ phase: nextPhase }) => {
        setPhase(nextPhase);
      });
      setLastResult(result);
      refreshMeta();
      setStatus(result.errors.length > 0 ? "error" : "done");
      return result;
    } catch (error) {
      console.error("[auto-sync] unexpected failure:", error);
      setStatus("error");
      return null;
    } finally {
      syncingRef.current = false;
      setPhase(null);
    }
  }, [refreshMeta]);

  const maybeRunAutoSync = useCallback(async () => {
    if (!isAutoSyncEnabled() || syncingRef.current) return;
    if (!shouldAutoSync()) return;
    await triggerSync();
  }, [triggerSync]);

  const maybeRunAutoSyncRef = useRef(maybeRunAutoSync);
  const refreshMetaRef = useRef(refreshMeta);
  maybeRunAutoSyncRef.current = maybeRunAutoSync;
  refreshMetaRef.current = refreshMeta;

  useEffect(() => {
    refreshMeta();
    function handleUpdate() {
      refreshMeta();
    }
    window.addEventListener("bm:auto-sync-updated", handleUpdate);
    return () => window.removeEventListener("bm:auto-sync-updated", handleUpdate);
  }, [refreshMeta]);

  // Paint the shell first, then hydrate local catalogs, then maybe auto-sync.
  // Hydrate runs once per session (startedRef); Strict Mode-safe via cancelled flag.
  useEffect(() => {
    if (isAuthRoute(pathname)) return;

    let cancelled = false;
    let syncTimer = 0;
    const bootTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (!startedRef.current) {
        startedRef.current = true;
        hydrateSyncedDocuments();
        markCatalogRestoredIfNeeded();
        refreshMetaRef.current();
        // Give the dashboard time to search the restored catalog before network sync.
        syncTimer = window.setTimeout(() => {
          if (!cancelled) void maybeRunAutoSyncRef.current();
        }, 2500);
      }
    }, 50);

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      window.clearTimeout(syncTimer);
    };
  }, [pathname]);

  // Periodic check while the tab stays open.
  useEffect(() => {
    if (!isAutoSyncEnabled() || isAuthRoute(pathname)) return;
    const intervalMs = getSyncCheckIntervalMs();
    const id = window.setInterval(() => {
      void maybeRunAutoSync();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [pathname, maybeRunAutoSync]);

  const value = useMemo<AutoSyncContextValue>(
    () => ({
      status,
      phase,
      lastAutoSyncAt,
      lastResult,
      triggerSync,
    }),
    [status, phase, lastAutoSyncAt, lastResult, triggerSync],
  );

  if (isAuthRoute(pathname)) {
    return <>{children}</>;
  }

  return (
    <AutoSyncContext.Provider value={value}>{children}</AutoSyncContext.Provider>
  );
}

export function useAutoSyncErrorCount(): number {
  const [count, setCount] = useState(() => getAutoSyncErrors().length);

  useEffect(() => {
    function handleUpdate() {
      setCount(getAutoSyncErrors().length);
    }
    window.addEventListener("bm:auto-sync-updated", handleUpdate);
    return () => window.removeEventListener("bm:auto-sync-updated", handleUpdate);
  }, []);

  return count;
}
