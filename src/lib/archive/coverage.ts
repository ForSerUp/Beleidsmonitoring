import { createServiceClient } from "@/lib/supabase/admin";
import {
  isArchivePipelineEnabled,
  isSourceAdapterEnabled,
  SOURCE_COVERAGE_STARTS,
} from "@/lib/archive/config";
import type { CoverageMetrics } from "@/lib/archive/types";

/** In-memory registry mirror for demo / pre-migration environments. */
export type SourceRegistryEntry = {
  id: string;
  name: string;
  organisation: string | null;
  monitoringArea: "NL" | "EU";
  enabled: boolean;
  approvedForBackfill: boolean;
  coverageContract: Record<string, unknown>;
  syncConfig: Record<string, unknown>;
  knownLimits: string[];
  featureFlag: string | null;
  licenceNotes: string | null;
};

const STATIC_REGISTRY: SourceRegistryEntry[] = [
  {
    id: "tweede_kamer",
    name: "Tweede Kamer Open Data",
    organisation: "Tweede Kamer der Staten-Generaal",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      collection: "Document SyncFeed",
      historyStart: "2008-01-01",
      incrementalBootstrapDays: 365,
    },
    syncConfig: { interactiveMaxPages: 10, workerPageBudget: 20 },
    knownLimits: [
      "HTTP sync max 20 SyncFeed pages",
      "preview extract 25 docs / 15MiB / 25 PDF pages / 20k chars",
    ],
    featureFlag: "SOURCE_TWEEDE_KAMER_BACKFILL_ENABLED",
    licenceNotes: "Open data; fair use",
  },
  {
    id: "officiele_bekendmakingen",
    name: "Officiële bekendmakingen (KOOP OEP)",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      collection: "officielepublicaties",
      defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.officiele_bekendmakingen,
    },
    syncConfig: { interactiveMaxPages: 10, coverageStart: SOURCE_COVERAGE_STARTS.officiele_bekendmakingen },
    knownLimits: ["Interactive sync max ~1000 records/run", "metadata-only"],
    featureFlag: "SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_ENABLED",
    licenceNotes: "Fair use",
  },
  {
    id: "eerste_kamer",
    name: "Eerste Kamer via KOOP",
    organisation: "Eerste Kamer / KOOP",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: { collection: "KOOP phrase Eerste Kamer", note: "derived" },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["Derived KOOP filter"],
    featureFlag: null,
    licenceNotes: null,
  },
  {
    id: "rijksoverheid",
    name: "Rijksoverheid-publicaties via KOOP",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: { defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.rijksoverheid },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["Creator filter may be incomplete"],
    featureFlag: null,
    licenceNotes: null,
  },
  {
    id: "bwb",
    name: "Wetten.nl / BWB",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: { defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.bwb },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["Default date 2026-01-01 incremental", "toestand XML URL only"],
    featureFlag: "SOURCE_BWB_BACKFILL_ENABLED",
    licenceNotes: "Fair use",
  },
  {
    id: "internetconsultatie",
    name: "Internetconsultatie",
    organisation: "Overheid.nl",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: { note: "open consultaties only — not full history" },
    syncConfig: { interactiveMaxPages: 1 },
    knownLimits: ["Open list only"],
    featureFlag: null,
    licenceNotes: null,
  },
  {
    id: "wetgevingskalender",
    name: "Wetgevingskalender",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      collection: "wgk + eur",
      defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.wetgevingskalender,
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["New adapter; metadata-focused"],
    featureFlag: "SOURCE_WETGEVINGSKALENDER_ENABLED",
    licenceNotes: "KOOP SRU public",
  },
  {
    id: "cvdr",
    name: "CVDR lokale regelingen",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      collection: "x-connection=cvdr",
      defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.cvdr,
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["Verify schema in staging before backfill"],
    featureFlag: "SOURCE_CVDR_ENABLED",
    licenceNotes: "KOOP SRU public",
  },
  {
    id: "open_raadsinformatie",
    name: "Open Raadsinformatie",
    organisation: "VNG / deelnemende overheden",
    monitoringArea: "NL",
    enabled: false,
    approvedForBackfill: false,
    coverageContract: {
      note: "coverage ≠ nationwide; legal approval required",
    },
    syncConfig: { interactiveMaxPages: 5 },
    knownLimits: [
      "Not all municipalities",
      "licence must be validated",
      "disabled until SOURCE_ORI_ENABLED",
    ],
    featureFlag: "SOURCE_ORI_ENABLED",
    licenceNotes: "Validate licence before production",
  },
];

export function getStaticRegistry(): SourceRegistryEntry[] {
  return STATIC_REGISTRY.map((entry) => ({
    ...entry,
    enabled: isSourceAdapterEnabled(entry.id, entry.featureFlag, entry.enabled),
  }));
}

export async function loadSourceRegistry(): Promise<SourceRegistryEntry[]> {
  if (!isArchivePipelineEnabled()) return getStaticRegistry();
  const supabase = createServiceClient();
  if (!supabase) return getStaticRegistry();
  const { data, error } = await supabase.from("bm_sources").select("*").order("id");
  if (error || !data?.length) {
    if (error) console.warn("[archive] loadSourceRegistry:", error.message);
    return getStaticRegistry();
  }
  return data.map((row) => {
    const featureFlag = (row.feature_flag as string | null) ?? null;
    const dbEnabled = Boolean(row.enabled);
    return {
      id: row.id as string,
      name: row.name as string,
      organisation: (row.organisation as string | null) ?? null,
      monitoringArea: ((row.monitoring_area as string) ?? "NL") as "NL" | "EU",
      enabled: isSourceAdapterEnabled(row.id as string, featureFlag, dbEnabled),
      approvedForBackfill: Boolean(row.approved_for_backfill),
      coverageContract: (row.coverage_contract as Record<string, unknown>) ?? {},
      syncConfig: (row.sync_config as Record<string, unknown>) ?? {},
      knownLimits: (row.known_limits as string[]) ?? [],
      featureFlag,
      licenceNotes: (row.licence_notes as string | null) ?? null,
    };
  });
}

export function coverageRatio(
  archived: number | null,
  upstream: number | null,
): number | null | "unknown" {
  if (upstream == null || upstream <= 0) return "unknown";
  if (archived == null) return "unknown";
  return Math.min(1, archived / upstream);
}

export async function computeCoverageMetrics(
  sourceId: string,
): Promise<CoverageMetrics> {
  const registry = await loadSourceRegistry();
  const entry = registry.find((r) => r.id === sourceId);
  const base: CoverageMetrics = {
    sourceId,
    upstreamTotal: null,
    rawRecords: null,
    canonicalDocuments: null,
    metadataCoverage: "unknown",
    textCoverage: "unknown",
    indexCoverage: "unknown",
    oldestSourceDate: null,
    newestSourceDate: null,
    checkpointCursor: null,
    checkpointWatermark: null,
    cursorLagHours: null,
    lastRunStatus: null,
    lastRunAt: null,
    lastError: null,
    knownLimits: entry?.knownLimits ?? [],
    coverageContract: entry?.coverageContract ?? {},
    approvedForBackfill: entry?.approvedForBackfill ?? false,
    enabled: entry?.enabled ?? true,
  };

  const supabase = createServiceClient();
  if (!supabase) return base;

  const [docs, raw, checkpoint, lastRun, texts] = await Promise.all([
    supabase
      .from("bm_documents")
      .select("id, published_at, body_text", { count: "exact" })
      .eq("source", sourceId)
      .order("published_at", { ascending: true })
      .limit(1),
    isArchivePipelineEnabled()
      ? supabase
          .from("bm_raw_records")
          .select("id", { count: "exact", head: true })
          .eq("source_id", sourceId)
          .eq("is_tombstone", false)
      : Promise.resolve({ count: null, error: null }),
    isArchivePipelineEnabled()
      ? supabase
          .from("bm_sync_checkpoints")
          .select("*")
          .eq("source_id", sourceId)
          .eq("stream_key", "default")
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isArchivePipelineEnabled()
      ? supabase
          .from("bm_sync_runs")
          .select("status, finished_at, started_at, error_message, counters")
          .eq("source_id", sourceId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isArchivePipelineEnabled()
      ? supabase
          .from("bm_document_texts")
          .select("id", { count: "exact", head: true })
      : Promise.resolve({ count: null, error: null }),
  ]);

  const newest = await supabase
    .from("bm_documents")
    .select("published_at")
    .eq("source", sourceId)
    .order("published_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const docCount = docs.count ?? null;
  base.canonicalDocuments = docCount;
  base.rawRecords = raw.count ?? null;
  base.oldestSourceDate =
    (docs.data?.[0] as { published_at?: string } | undefined)?.published_at ?? null;
  base.newestSourceDate =
    (newest.data as { published_at?: string } | null)?.published_at ?? null;

  const cp = checkpoint.data as {
    cursor_value?: string;
    watermark?: string;
    updated_at?: string;
  } | null;
  if (cp) {
    base.checkpointCursor = cp.cursor_value ?? null;
    base.checkpointWatermark = cp.watermark ?? null;
    if (cp.updated_at) {
      base.cursorLagHours =
        (Date.now() - new Date(cp.updated_at).getTime()) / 3_600_000;
    }
  }

  const run = lastRun.data as {
    status?: string;
    finished_at?: string;
    started_at?: string;
    error_message?: string;
    counters?: { upstreamTotal?: number };
  } | null;
  if (run) {
    base.lastRunStatus = run.status ?? null;
    base.lastRunAt = run.finished_at ?? run.started_at ?? null;
    base.lastError = run.error_message ?? null;
    if (typeof run.counters?.upstreamTotal === "number") {
      base.upstreamTotal = run.counters.upstreamTotal;
    }
  }

  base.metadataCoverage = coverageRatio(base.rawRecords ?? docCount, base.upstreamTotal);

  // Text coverage: documents with non-empty body_text vs all docs (projection heuristic)
  if (docCount && docCount > 0) {
    const withText = await supabase
      .from("bm_documents")
      .select("id", { count: "exact", head: true })
      .eq("source", sourceId)
      .neq("body_text", "");
    const textCount = withText.count ?? 0;
    base.textCoverage = coverageRatio(textCount, docCount);
    // Index ≈ documents with search_vector (all rows have generated column)
    base.indexCoverage = coverageRatio(docCount, docCount);
  }

  if (texts.count != null && docCount) {
    base.textCoverage = coverageRatio(texts.count, docCount);
  }

  return base;
}

export async function computeAllCoverageMetrics(): Promise<CoverageMetrics[]> {
  const registry = await loadSourceRegistry();
  const nl = registry.filter((r) => r.monitoringArea === "NL");
  return Promise.all(nl.map((r) => computeCoverageMetrics(r.id)));
}
