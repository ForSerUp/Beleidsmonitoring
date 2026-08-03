/** Default rolling window for routine EU sync (days). */
export const EU_DEFAULT_SYNC_DAYS = 90;

/** Max SPARQL/API pages per historical sync request (safety cap). */
export const EU_HISTORICAL_MAX_PAGES = 5;

/** Documents per page during historical sync. */
export const EU_HISTORICAL_PAGE_SIZE = 50;

/** Earliest year we document as reliably queryable via Cellar SPARQL. */
export const EU_CELLAR_RELIABLE_FROM_YEAR = 2000;

/** Have Your Say: closed initiatives available but paginated. */
export const EU_HYS_RELIABLE_FROM_YEAR = 2015;

/** EP Open Data: year filter recommended; full archive from ~1972. */
export const EU_EP_OPEN_DATA_RELIABLE_FROM_YEAR = 2000;

export function getEuHistoryYears(): number {
  const raw = process.env.EU_HISTORY_YEARS;
  if (!raw?.trim()) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(parsed, 20);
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
    if (years > 0) {
      const date = new Date();
      date.setFullYear(date.getFullYear() - years);
      return date.toISOString().slice(0, 10);
    }
  }

  return defaultEuSyncDateFrom();
}

export function resolveEuMaxPages(options?: EuSyncWindowOptions): number {
  const requested = options?.maxPages ?? EU_HISTORICAL_MAX_PAGES;
  return Math.min(Math.max(1, requested), EU_HISTORICAL_MAX_PAGES);
}

export function yearFromDateFrom(dateFrom: string): number {
  const year = Number.parseInt(dateFrom.slice(0, 4), 10);
  return Number.isFinite(year) ? year : new Date().getFullYear();
}
