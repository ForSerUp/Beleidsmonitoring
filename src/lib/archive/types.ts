/**
 * Archive connector contract — raw page + pagination evidence.
 * Legacy DocumentSourceAdapter continues to serve the product sync path.
 */

export type RawSourceRecord = {
  externalId: string;
  sourceVersion?: string | null;
  rawHash: string;
  payload: unknown;
  contentType?: string | null;
  httpStatus?: number | null;
  isTombstone?: boolean;
  publishedAt?: string | null;
  modifiedAt?: string | null;
  sourceUrl?: string | null;
  title?: string | null;
};

export type SourcePage = {
  records: RawSourceRecord[];
  nextCursor: string | null;
  upstreamTotal: number | null;
  hasMore: boolean;
  watermark: string | null;
  retryAfterMs?: number;
};

export type ArchiveSyncMode = "incremental" | "backfill" | "reconcile" | "extract";

export type ArchiveRunStatus =
  | "queued"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type ArchiveRunCounters = {
  pages?: number;
  discovered?: number;
  rawStored?: number;
  normalised?: number;
  new?: number;
  changed?: number;
  tombstoned?: number;
  duplicate?: number;
  rejected?: number;
  assetsQueued?: number;
  textExtracted?: number;
  errors?: number;
};

export type CoverageMetrics = {
  sourceId: string;
  upstreamTotal: number | null;
  rawRecords: number | null;
  canonicalDocuments: number | null;
  metadataCoverage: number | null | "unknown";
  textCoverage: number | null | "unknown";
  indexCoverage: number | null | "unknown";
  oldestSourceDate: string | null;
  newestSourceDate: string | null;
  checkpointCursor: string | null;
  checkpointWatermark: string | null;
  cursorLagHours: number | null;
  lastRunStatus: string | null;
  lastRunAt: string | null;
  lastError: string | null;
  knownLimits: string[];
  coverageContract: Record<string, unknown>;
  approvedForBackfill: boolean;
  enabled: boolean;
};

export interface PageConnector {
  sourceId: string;
  streamKey: string;
  listPage(cursor: string | null, options?: {
    dateFrom?: string;
    dateTo?: string;
    pageBudget?: number;
  }): Promise<SourcePage>;
}
