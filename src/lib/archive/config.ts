/**
 * Server-only feature flags and per-source sync budgets for the archive pipeline.
 * Interactive HTTP sync stays bounded; backfill workers use separate budgets.
 */

function envFlag(name: string, defaultValue = false): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return defaultValue;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Master switch for durable archive jobs / checkpoint DB writes. */
export function isArchivePipelineEnabled(): boolean {
  return envFlag("ARCHIVE_PIPELINE_ENABLED", false);
}

/** Prefer server FTS over the 3000-row client cache for archive search. */
export function isArchiveSearchEnabled(): boolean {
  if (envFlag("ARCHIVE_SEARCH_ENABLED", false)) return true;
  // When the archive pipeline is active, default to FTS for text queries.
  return isArchivePipelineEnabled();
}

export function isSourceBackfillEnabled(sourceId: string): boolean {
  const key = `SOURCE_${sourceId.toUpperCase()}_BACKFILL_ENABLED`;
  return isArchivePipelineEnabled() && envFlag(key, false);
}

export function isSourceAdapterEnabled(
  sourceId: string,
  featureFlag: string | null | undefined,
  defaultEnabled = true,
): boolean {
  if (!featureFlag) return defaultEnabled;
  return envFlag(featureFlag, defaultEnabled);
}

/** Interactive / HTTP sync page budget (not backfill). */
export function getInteractiveMaxPages(sourceId: string): number {
  if (sourceId === "internetconsultatie") return 1;
  return envInt("SYNC_INTERACTIVE_MAX_PAGES", 10);
}

/** Preview extract cap for interactive TK sync (not archive workers). */
export function getInteractiveExtractCap(): number {
  return envInt("SYNC_INTERACTIVE_EXTRACT_CAP", 25);
}

/** Worker page budget per backfill/incremental job batch. */
export function getWorkerPageBudget(sourceId: string): number {
  if (sourceId === "tweede_kamer") {
    return envInt("SOURCE_TWEEDE_KAMER_WORKER_PAGES", 20);
  }
  return envInt("ARCHIVE_WORKER_PAGE_BUDGET", 25);
}

/** Default coverage-start dates (ISO date) — no longer hard-hidden in adapters only. */
export const SOURCE_COVERAGE_STARTS: Record<string, string> = {
  officiele_bekendmakingen: "2025-01-01",
  eerste_kamer: "2025-01-01",
  rijksoverheid: "2025-07-01",
  bwb: "2026-01-01",
  wetgevingskalender: "2024-01-01",
  cvdr: "2024-01-01",
};

export function getCoverageStart(
  sourceId: string,
  mode: "incremental" | "backfill" = "incremental",
): string | null {
  if (mode === "backfill") {
    const backfillStart = process.env[`SOURCE_${sourceId.toUpperCase()}_BACKFILL_FROM`]?.trim();
    if (backfillStart) return backfillStart.slice(0, 10);
    // Default: last 2 years for NL archive backfills (plan scope).
    const twoYearsAgo = new Date();
    twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
    return twoYearsAgo.toISOString().slice(0, 10);
  }
  const override = process.env[`SOURCE_${sourceId.toUpperCase()}_COVERAGE_START`]?.trim();
  if (override) return override.slice(0, 10);
  return SOURCE_COVERAGE_STARTS[sourceId] ?? null;
}

export function resolveSinceDate(
  sourceId: string,
  params?: { since?: string; dateFrom?: string; historical?: boolean },
): string | undefined {
  if (params?.since) return params.since.slice(0, 10);
  if (params?.dateFrom) return params.dateFrom.slice(0, 10);
  if (params?.historical) {
    return getCoverageStart(sourceId, "backfill") ?? undefined;
  }
  return getCoverageStart(sourceId, "incremental") ?? undefined;
}
