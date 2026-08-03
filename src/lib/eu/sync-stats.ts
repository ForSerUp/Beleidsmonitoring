import type { DocumentSource } from "@/lib/types";

export interface EuSourceSyncStats {
  sourceId: DocumentSource;
  fetched: number;
  accepted: number;
  rejected: number;
  duplicates: number;
  linkedToDossier: number;
  dossiersCreated: number;
  pendingReview: number;
  oldestAccepted: string | null;
  lastSyncAt: string | null;
}

const statsBySource = new Map<DocumentSource, EuSourceSyncStats>();

export function recordEuSourceSyncStats(
  sourceId: DocumentSource,
  patch: Partial<EuSourceSyncStats> & { fetched: number; accepted: number },
): EuSourceSyncStats {
  const previous = statsBySource.get(sourceId);
  const entry: EuSourceSyncStats = {
    sourceId,
    fetched: patch.fetched,
    accepted: patch.accepted,
    rejected: patch.rejected ?? 0,
    duplicates: patch.duplicates ?? 0,
    linkedToDossier: patch.linkedToDossier ?? 0,
    dossiersCreated: patch.dossiersCreated ?? 0,
    pendingReview: patch.pendingReview ?? 0,
    oldestAccepted: patch.oldestAccepted ?? previous?.oldestAccepted ?? null,
    lastSyncAt: new Date().toISOString(),
  };
  statsBySource.set(sourceId, entry);
  return entry;
}

export function getEuSourceSyncStats(
  sourceId?: DocumentSource,
): EuSourceSyncStats[] {
  if (sourceId) {
    const entry = statsBySource.get(sourceId);
    return entry ? [entry] : [];
  }
  return [...statsBySource.values()];
}

export function getEuIngestionSummary(): {
  totalAccepted: number;
  totalRejected: number;
  totalDuplicates: number;
  linkedToDossierPct: number;
  oldestRecord: string | null;
  lastSyncAt: string | null;
} {
  const all = getEuSourceSyncStats();
  const totalAccepted = all.reduce((sum, item) => sum + item.accepted, 0);
  const totalRejected = all.reduce((sum, item) => sum + item.rejected, 0);
  const totalDuplicates = all.reduce((sum, item) => sum + item.duplicates, 0);
  const totalLinked = all.reduce((sum, item) => sum + item.linkedToDossier, 0);
  const oldestRecord =
    all
      .map((item) => item.oldestAccepted)
      .filter(Boolean)
      .sort()[0] ?? null;
  const lastSyncAt =
    all
      .map((item) => item.lastSyncAt)
      .filter(Boolean)
      .sort()
      .reverse()[0] ?? null;

  return {
    totalAccepted,
    totalRejected,
    totalDuplicates,
    linkedToDossierPct:
      totalAccepted === 0 ? 0 : Math.round((totalLinked / totalAccepted) * 100),
    oldestRecord,
    lastSyncAt,
  };
}
