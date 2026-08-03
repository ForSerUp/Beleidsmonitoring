/**
 * EU sync window + page budgets — aligned with NL archive defaults (~2 years,
 * multi-page interactive fetch) so routine sync builds a comparable corpus.
 */

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Default rolling window for routine EU sync (~2 years, same as NL backfill). */
export const EU_DEFAULT_SYNC_DAYS = 730;

/** Max SPARQL/API pages per historical / full sync request (safety cap). */
export const EU_HISTORICAL_MAX_PAGES = 20;

/** Documents per page during historical sync (adapter targets). */
export const EU_HISTORICAL_PAGE_SIZE = 50;

/** Default interactive page budget — mirrors NL `SYNC_INTERACTIVE_MAX_PAGES`. */
export const EU_INTERACTIVE_MAX_PAGES_DEFAULT = 10;

/** Earliest year we document as reliably queryable via Cellar SPARQL. */
export const EU_CELLAR_RELIABLE_FROM_YEAR = 2000;

/** Have Your Say: closed initiatives available but paginated. */
export const EU_HYS_RELIABLE_FROM_YEAR = 2015;

/** EP Open Data: year filter recommended; full archive from ~1972. */
export const EU_EP_OPEN_DATA_RELIABLE_FROM_YEAR = 2000;

/** Default history depth in years when `EU_HISTORY_YEARS` is unset (NL-like). */
export const EU_DEFAULT_HISTORY_YEARS = 2;

export function getEuHistoryYears(): number {
  const raw = process.env.EU_HISTORY_YEARS;
  if (!raw?.trim()) return EU_DEFAULT_HISTORY_YEARS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return EU_DEFAULT_HISTORY_YEARS;
  return Math.min(parsed, 20);
}

export function getEuInteractiveMaxPages(): number {
  return Math.min(
    envInt("EU_SYNC_INTERACTIVE_MAX_PAGES", EU_INTERACTIVE_MAX_PAGES_DEFAULT),
    EU_HISTORICAL_MAX_PAGES,
  );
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
  page?: number;
  maxPages?: number;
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

/**
 * Page budget for one EU source sync.
 * Incremental `since` pulls stay at 1 page; full / historical use interactive or
 * historical caps (mirrors NL interactive vs backfill budgets).
 */
export function resolveEuFetchPages(options?: EuSyncWindowOptions): number {
  if (options?.maxPages != null) {
    return Math.min(
      Math.max(1, options.maxPages),
      EU_HISTORICAL_MAX_PAGES,
    );
  }
  // Watermark incremental: one page of recent items is enough.
  if (options?.since && !options?.historical && !options?.dateFrom) {
    return 1;
  }
  if (options?.historical) {
    return resolveEuMaxPages(options);
  }
  return getEuInteractiveMaxPages();
}

export function resolveEuMaxPages(options?: EuSyncWindowOptions): number {
  const requested = options?.maxPages ?? getEuInteractiveMaxPages();
  return Math.min(Math.max(1, requested), EU_HISTORICAL_MAX_PAGES);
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
