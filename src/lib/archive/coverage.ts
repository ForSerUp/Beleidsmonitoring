import { createServiceClient } from "@/lib/supabase/admin";
import {
  isArchivePipelineEnabled,
  isSourceAdapterEnabled,
  SOURCE_COVERAGE_STARTS,
} from "@/lib/archive/config";
import {
  bodyLooksSubstantive,
  hasResourceExtractFlag,
} from "@/lib/archive/text-quality";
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
    approvedForBackfill: true,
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
    approvedForBackfill: true,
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
    coverageContract: {
      collection: "officielepublicaties",
      derivedFilter: 'dt.creator="Eerste Kamer"',
      note: "derived via KOOP — no independent EK API",
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: [
      "Afgeleid via KOOP (creator-filter)",
      "Geen eigen open-data-API",
      "Overlapt met OEP-records — link via identifiers, merge niet",
    ],
    featureFlag: null,
    licenceNotes: "Fair use (via KOOP)",
  },
  {
    id: "rijksoverheid",
    name: "Rijksoverheid-publicaties via KOOP",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.rijksoverheid,
      derivedFilter: "ministry creator allow-list",
      note: "derived via KOOP — no document RSS",
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: [
      "Afgeleid via KOOP (ministeriële creator-lijst)",
      "Geen document-RSS meer",
      "Overlapt met OEP — link via oep_id/kst, merge niet",
    ],
    featureFlag: null,
    licenceNotes: "Fair use (via KOOP)",
  },
  {
    id: "bwb",
    name: "Wetten.nl / BWB",
    organisation: "KOOP / Logius",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: true,
    coverageContract: { defaultIncrementalFrom: SOURCE_COVERAGE_STARTS.bwb },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: ["Default date 2026-01-01 incremental", "toestand XML URL only"],
    featureFlag: "SOURCE_BWB_BACKFILL_ENABLED",
    licenceNotes: "Fair use",
  },
  {
    id: "internetconsultatie",
    name: "Internetconsultatie (alleen open)",
    organisation: "Overheid.nl",
    monitoringArea: "NL",
    enabled: true,
    approvedForBackfill: false,
    coverageContract: {
      note: "open consultaties only — not full history",
      endpoint: "rest/openconsultaties",
    },
    syncConfig: { interactiveMaxPages: 1 },
    knownLimits: [
      "Alleen open consultaties",
      "Geen gesloten historiek of bijlagen",
      "Geen full-text extractie",
    ],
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
      documentType: "Wetgevingskalender",
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: [
      "Metadata-focused (WGK/EUR)",
      "Zichtbaar als documenttype Wetgevingskalender",
    ],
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
      documentType: "Lokale regeling",
    },
    syncConfig: { interactiveMaxPages: 10 },
    knownLimits: [
      "Documenttype Lokale regeling",
      "Org-mapping Gemeente/Provincie/Waterschap",
      "Verify schema before backfill",
    ],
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

  // bm_document_texts has no source_id column — only document_version_id —
  // so a global texts count must not override per-source textCoverage.
  const [docs, raw, checkpoint, lastRun] = await Promise.all([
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

  if (docCount && docCount > 0) {
    const { data: bodyRows } = await supabase
      .from("bm_documents")
      .select("body_text, metadata")
      .eq("source", sourceId)
      .limit(5000);

    const substantiveCount = (bodyRows ?? []).filter((row) => {
      const body = (row as { body_text?: string }).body_text ?? "";
      const metadata = (row as { metadata?: Record<string, unknown> }).metadata;
      return bodyLooksSubstantive(body) || hasResourceExtractFlag(metadata);
    }).length;

    // Prefer per-source substantive-body heuristic (bodyLooksSubstantive /
    // hasResourceExtractFlag) over any global bm_document_texts count.
    base.textCoverage = coverageRatio(substantiveCount, docCount);
    base.indexCoverage = coverageRatio(docCount, docCount);
  }

  return base;
}

export async function computeAllCoverageMetrics(): Promise<CoverageMetrics[]> {
  const registry = await loadSourceRegistry();
  const nl = registry.filter((r) => r.monitoringArea === "NL");
  return Promise.all(nl.map((r) => computeCoverageMetrics(r.id)));
}
