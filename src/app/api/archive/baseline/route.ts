import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import {
  isArchivePipelineEnabled,
  isArchiveSearchEnabled,
} from "@/lib/archive/config";
import { bodyLooksSubstantive, hasResourceExtractFlag } from "@/lib/archive/text-quality";
import { listEnabledBreadthSources } from "@/lib/archive/breadth-config";
import { expandFtsQuery } from "@/lib/search/expand-fts-query";

export const runtime = "nodejs";

/** Baseline metrics for archive recall (docs, text quality, CE query). */
export async function GET() {
  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase service client niet beschikbaar" },
      { status: 503 },
    );
  }

  const ceExpanded = expandFtsQuery("circulaire economie");

  const [total, tk, oep, bwb, sample, ceCount, ceExpandedCount, outboxPending, outboxDead] =
    await Promise.all([
      supabase.from("bm_documents").select("id", { count: "exact", head: true }),
      supabase
        .from("bm_documents")
        .select("id", { count: "exact", head: true })
        .eq("source", "tweede_kamer"),
      supabase
        .from("bm_documents")
        .select("id", { count: "exact", head: true })
        .eq("source", "officiele_bekendmakingen"),
      supabase
        .from("bm_documents")
        .select("id", { count: "exact", head: true })
        .eq("source", "bwb"),
      supabase.from("bm_documents").select("body_text, metadata").limit(2000),
      supabase.rpc("bm_search_documents_archive_count", {
        search_query: "circulaire economie",
        min_score: 0,
        filter_area: "NL",
      }),
      supabase.rpc("bm_search_documents_archive_count", {
        search_query: ceExpanded,
        min_score: 0,
        filter_area: "NL",
      }),
      supabase
        .from("bm_outbox_events")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .eq("event_type", "extract_text"),
      supabase
        .from("bm_outbox_events")
        .select("id", { count: "exact", head: true })
        .eq("status", "dead")
        .eq("event_type", "extract_text"),
    ]);

  const rows = sample.data ?? [];
  const substantive = rows.filter(
    (row) =>
      bodyLooksSubstantive(row.body_text) ||
      hasResourceExtractFlag(row.metadata as Record<string, unknown>),
  ).length;
  const extractedOk = rows.filter((row) => {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    return meta.resourceExtracted === true || Boolean(meta.textExtractedAt);
  }).length;

  return NextResponse.json({
    ok: true,
    measuredAt: new Date().toISOString(),
    archivePipelineEnabled: isArchivePipelineEnabled(),
    archiveSearchEnabled: isArchiveSearchEnabled(),
    documents: {
      total: total.count ?? 0,
      tweede_kamer: tk.count ?? 0,
      officiele_bekendmakingen: oep.count ?? 0,
      bwb: bwb.count ?? 0,
    },
    search: {
      circulaireEconomieHits:
        ceCount.error || ceCount.data == null ? null : Number(ceCount.data),
      circulaireEconomieHitsExpanded:
        ceExpandedCount.error || ceExpandedCount.data == null
          ? null
          : Number(ceExpandedCount.data),
      ftsQueryExpanded: ceExpanded,
    },
    extract: {
      outboxPending: outboxPending.count ?? null,
      outboxDead: outboxDead.count ?? null,
    },
    textQuality: {
      substantiveSampleRatio: rows.length ? substantive / rows.length : null,
      extractedFlagSampleRatio: rows.length ? extractedOk / rows.length : null,
      sampleSize: rows.length,
    },
    breadthSourcesEnabled: listEnabledBreadthSources().map((gate) => gate.id),
  });
}
