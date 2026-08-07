/**
 * EU sync window + page budgets — aligned with NL archive defaults (~2 years,
 * multi-page interactive fetch) so routine sync builds a comparable corpus.
 *
 * Depth is bounded and configureerbaar via env; priority bronnen krijgen
 * hogere page budgets dan proxy-bronnen (council/comitology).
 */

import type { DocumentSource } from "@/lib/types";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Default rolling window for routine EU sync (~2 years, same as NL backfill). */
export const EU_DEFAULT_SYNC_DAYS = 730;

/**
 * Absolute hard cap for pages per source per sync request.
 * Override with `EU_SYNC_HARD_MAX_PAGES` (still clamped to 40).
 */
export const EU_SYNC_HARD_MAX_PAGES_DEFAULT = 20;
export const EU_SYNC_HARD_MAX_PAGES_CEILING = 40;

/** @deprecated Use getEuHardMaxPages() — kept for existing imports. */
export const EU_HISTORICAL_MAX_PAGES = EU_SYNC_HARD_MAX_PAGES_DEFAULT;

/** Documents per page during historical sync (adapter targets). */
export const EU_HISTORICAL_PAGE_SIZE = 50;

/** Default interactive page budget ceiling (priority tier uses the full amount). */
export const EU_INTERACTIVE_MAX_PAGES_DEFAULT = 15;

/** Default historical page budget (admin “Historische sync” / depth script). */
export const EU_HISTORICAL_MAX_PAGES_DEFAULT = 20;

/** Earliest year we document as reliably queryable via Cellar SPARQL. */
export const EU_CELLAR_RELIABLE_FROM_YEAR = 2000;

/** Have Your Say: closed initiatives available but paginated. */
export const EU_HYS_RELIABLE_FROM_YEAR = 2015;

/** EP Open Data: year filter recommended; full archive from ~1972. */
export const EU_EP_OPEN_DATA_RELIABLE_FROM_YEAR = 2000;

/** Default history depth in years when `EU_HISTORY_YEARS` is unset (NL-like). */
export const EU_DEFAULT_HISTORY_YEARS = 2;

/** Priority sources for NL-scale EU monitoring depth. */
export const EU_PRIORITY_DEPTH_SOURCES = [
  "have_your_say",
  "eur_lex",
  "cellar",
  "ep_open_data",
  "ep_legislative_observatory",
] as const;

/** Proxy / partial sources — keep page budgets low. */
export const EU_PROXY_DEPTH_SOURCES = [
  "council_register",
  "comitology_register",
] as const;

export type EuDepthTier = "priority" | "standard" | "proxy";

const PRIORITY_SET = new Set<string>(EU_PRIORITY_DEPTH_SOURCES);
const PROXY_SET = new Set<string>(EU_PROXY_DEPTH_SOURCES);

/** Interactive defaults per tier (before global env ceilings). */
const TIER_INTERACTIVE_DEFAULTS: Record<EuDepthTier, number> = {
  priority: 15,
  standard: 10,
  proxy: 3,
};

/** Historical defaults per tier (before global env ceilings). */
const TIER_HISTORICAL_DEFAULTS: Record<EuDepthTier, number> = {
  priority: 20,
  standard: 12,
  proxy: 5,
};

export function getEuHardMaxPages(): number {
  return Math.min(
    envInt("EU_SYNC_HARD_MAX_PAGES", EU_SYNC_HARD_MAX_PAGES_DEFAULT),
    EU_SYNC_HARD_MAX_PAGES_CEILING,
  );
}

export function getEuHistoryYears(): number {
  const raw = process.env.EU_HISTORY_YEARS;
  if (!raw?.trim()) return EU_DEFAULT_HISTORY_YEARS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return EU_DEFAULT_HISTORY_YEARS;
  return Math.min(parsed, 20);
}

/** Global interactive ceiling (env). Per-source tiers cannot exceed this. */
export function getEuInteractiveMaxPages(): number {
  return Math.min(
    envInt("EU_SYNC_INTERACTIVE_MAX_PAGES", EU_INTERACTIVE_MAX_PAGES_DEFAULT),
    getEuHardMaxPages(),
  );
}

/** Global historical ceiling (env). Per-source tiers cannot exceed this. */
export function getEuHistoricalMaxPages(): number {
  return Math.min(
    envInt("EU_SYNC_HISTORICAL_MAX_PAGES", EU_HISTORICAL_MAX_PAGES_DEFAULT),
    getEuHardMaxPages(),
  );
}

export function getEuDepthTier(sourceId?: string | null): EuDepthTier {
  if (!sourceId) return "standard";
  if (PRIORITY_SET.has(sourceId)) return "priority";
  if (PROXY_SET.has(sourceId)) return "proxy";
  return "standard";
}

export function defaultEuSyncDateFrom(): string {
  const date = new Date();
  date.setDate(date.getDate() - EU_DEFAULT_SYNC_DAYS);
  return date.toISOString().slice(0, 10);
}

export interface EuSyncWindowOptions {
  dateFrom?: string;
  since?: string;
  historical?: boolean;
  /** 1-based start page (checkpoint resume). */
  page?: number;
  maxPages?: number;
  /** When set, applies per-source tier budgets. */
  sourceId?: string | DocumentSource;
}

/** Resolves the `dateFrom` filter for EU adapters. */
export function resolveEuSyncDateFrom(options?: EuSyncWindowOptions): string {
  if (options?.since) return options.since.slice(0, 10);
  if (options?.dateFrom) return options.dateFrom.slice(0, 10);

  if (options?.historical) {
    const years = getEuHistoryYears();
    const date = new Date();
    date.setFullYear(date.getFullYear() - years);
    return date.toISOString().slice(0, 10);
  }

  return defaultEuSyncDateFrom();
}

function clampPages(n: number, hardCap: number): number {
  return Math.min(Math.max(1, Math.floor(n)), hardCap);
}

/**
 * Tier default for one source (ignores explicit maxPages / since=1 shortcuts).
 */
export function getEuSourceTierPageBudget(
  sourceId: string | undefined,
  mode: "interactive" | "historical",
): number {
  const tier = getEuDepthTier(sourceId);
  const tierDefault =
    mode === "historical"
      ? TIER_HISTORICAL_DEFAULTS[tier]
      : TIER_INTERACTIVE_DEFAULTS[tier];
  const ceiling =
    mode === "historical"
      ? getEuHistoricalMaxPages()
      : getEuInteractiveMaxPages();
  // Proxy tier can be lowered further via env without affecting priority sources.
  if (tier === "proxy") {
    const proxyCap = envInt("EU_SYNC_PROXY_MAX_PAGES", tierDefault);
    return clampPages(Math.min(tierDefault, proxyCap, ceiling), getEuHardMaxPages());
  }
  return clampPages(Math.min(tierDefault, ceiling), getEuHardMaxPages());
}

/**
 * Page budget for one EU source sync.
 * - Explicit `maxPages` wins (still hard-capped).
 * - Incremental `since` alone stays at 1 page.
 * - Historical / full sync use per-source tier budgets.
 */
export function resolveEuFetchPages(options?: EuSyncWindowOptions): number {
  const hardCap = getEuHardMaxPages();

  if (options?.maxPages != null) {
    return clampPages(options.maxPages, hardCap);
  }

  // Watermark incremental: one page of recent items is enough.
  if (options?.since && !options?.historical && !options?.dateFrom) {
    return 1;
  }

  const mode = options?.historical ? "historical" : "interactive";
  const sourceId =
    typeof options?.sourceId === "string" ? options.sourceId : undefined;
  return getEuSourceTierPageBudget(sourceId, mode);
}

/**
 * Historical page budget (admin / depth script). Prefer resolveEuFetchPages
 * with `{ historical: true, sourceId }` for per-source tiers.
 */
export function resolveEuMaxPages(options?: EuSyncWindowOptions): number {
  return resolveEuFetchPages({ ...options, historical: true });
}

/** 1-based start page for checkpoint resume (`page` option). */
export function resolveEuStartPage(options?: EuSyncWindowOptions): number {
  const page = options?.page;
  if (page == null || !Number.isFinite(page)) return 1;
  return Math.max(1, Math.floor(page));
}

export function yearFromDateFrom(dateFrom: string): number {
  const year = Number.parseInt(dateFrom.slice(0, 4), 10);
  return Number.isFinite(year) ? year : new Date().getFullYear();
}

/** Inclusive calendar years from `dateFrom` through the current year (newest first). */
export function yearsInEuSyncWindow(dateFrom: string): number[] {
  const start = yearFromDateFrom(dateFrom);
  const end = new Date().getFullYear();
  const years: number[] = [];
  for (let year = end; year >= start; year -= 1) {
    years.push(year);
  }
  return years.length > 0 ? years : [end];
}

/** Human-readable depth summary for docs / admin / probes. */
export function describeEuSyncDepthLimits(): {
  hardMaxPages: number;
  interactiveCeiling: number;
  historicalCeiling: number;
  historyYears: number;
  tierInteractive: Record<EuDepthTier, number>;
  tierHistorical: Record<EuDepthTier, number>;
} {
  return {
    hardMaxPages: getEuHardMaxPages(),
    interactiveCeiling: getEuInteractiveMaxPages(),
    historicalCeiling: getEuHistoricalMaxPages(),
    historyYears: getEuHistoryYears(),
    tierInteractive: {
      priority: getEuSourceTierPageBudget("have_your_say", "interactive"),
      standard: getEuSourceTierPageBudget("official_journal", "interactive"),
      proxy: getEuSourceTierPageBudget("council_register", "interactive"),
    },
    tierHistorical: {
      priority: getEuSourceTierPageBudget("have_your_say", "historical"),
      standard: getEuSourceTierPageBudget("official_journal", "historical"),
      proxy: getEuSourceTierPageBudget("council_register", "historical"),
    },
  };
}
