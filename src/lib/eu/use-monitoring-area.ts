"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { MonitoringArea } from "@/lib/types";

const STORAGE_KEY = "bm:monitoring-area";

/** Reads the last-selected monitoring area (client-only; defaults to NL). */
export function getStoredMonitoringArea(): MonitoringArea {
  if (typeof window === "undefined") return "NL";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "EU" ? "EU" : "NL";
  } catch {
    return "NL";
  }
}

export function setStoredMonitoringArea(area: MonitoringArea): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, area);
  } catch {
    // Storage unavailable — the URL remains the source of truth.
  }
}

/**
 * Resolves the active monitoring area. The URL is the source of truth
 * whenever the current route is under `/monitoring/nl` or `/monitoring/eu`;
 * document pages opened from EU search (`from=eu-search`) count as EU.
 * Elsewhere it falls back to the last-selected area (persisted in
 * `localStorage`) so the navbar stays consistent across the app.
 */
export function useCurrentMonitoringArea(): MonitoringArea {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fromEuSearch =
    Boolean(pathname?.startsWith("/documents")) &&
    searchParams?.get("from") === "eu-search";
  const [fallback, setFallback] = useState<MonitoringArea>("NL");

  useEffect(() => {
    if (pathname?.startsWith("/monitoring/eu") || fromEuSearch) {
      setStoredMonitoringArea("EU");
      setFallback("EU");
      return;
    }
    if (pathname?.startsWith("/monitoring/nl")) {
      setStoredMonitoringArea("NL");
      setFallback("NL");
      return;
    }
    setFallback(getStoredMonitoringArea());
  }, [pathname, fromEuSearch]);

  if (pathname?.startsWith("/monitoring/eu") || fromEuSearch) return "EU";
  if (pathname?.startsWith("/monitoring/nl")) return "NL";
  return fallback;
}
