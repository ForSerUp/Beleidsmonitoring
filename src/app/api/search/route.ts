import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/admin";
import {
  isArchiveSearchEnabled,
  isArchivePipelineEnabled,
} from "@/lib/archive/config";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import { search as localSearch } from "@/lib/data/repository";

export const runtime = "nodejs";

const querySchema = z.object({
  q: z.string().default(""),
  source: z.string().optional(),
  area: z.enum(["NL", "EU"]).optional(),
  limit: z.coerce.number().int().positive().max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  minScore: z.coerce.number().min(0).default(0),
});

/**
 * Server-side archive search over the full Supabase catalog (FTS).
 * Enabled when ARCHIVE_SEARCH_ENABLED=true; otherwise falls back to local cache search.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    source: url.searchParams.get("source") ?? undefined,
    area: url.searchParams.get("area") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
    minScore: url.searchParams.get("minScore") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.message },
      { status: 400 },
    );
  }

  const { q, source, area, limit, offset, minScore } = parsed.data;
  const archiveOn =
    isArchiveSearchEnabled() ||
    (isArchivePipelineEnabled() && !isDemoMode() && !isAuthSkipped());

  if (!archiveOn || !q.trim()) {
    const local = localSearch(q, {}, "newest");
    let slice = local.results;
    if (source) {
      slice = slice.filter((r) => r.document.source === source);
    }
    if (area) {
      slice = slice.filter(
        (r) => (r.document.monitoringArea ?? "NL") === area,
      );
    }
    const page = slice.slice(offset, offset + limit);
    return NextResponse.json({
      ok: true,
      mode: "client_cache",
      note: "ARCHIVE_SEARCH_ENABLED uit of lege query — lokale cache (max ~3000).",
      total: slice.length,
      offset,
      limit,
      results: page.map((r) => ({
        id: r.document.id,
        title: r.document.title,
        documentType: r.document.documentType,
        publishedAt: r.document.publishedAt,
        organisation: r.document.organisation,
        summary: r.document.summary,
        sourceUrl: r.document.sourceUrl,
        source: r.document.source,
        monitoringArea: r.document.monitoringArea ?? "NL",
        rank: r.contextScore,
        contentAvailability: r.document.bodyText ? "text" : "metadata",
      })),
    });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase service client niet beschikbaar" },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.rpc("bm_search_documents_archive", {
    search_query: q,
    min_score: minScore,
    filter_source: source ?? null,
    filter_area: area ?? null,
    result_limit: limit,
    result_offset: offset,
  });

  if (error) {
    // Fallback to older RPC if migration 003 not applied yet
    const legacy = await supabase.rpc("bm_search_documents", {
      search_query: q,
      min_score: minScore,
    });
    if (legacy.error) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 },
      );
    }
    const rows = (legacy.data ?? []) as Array<{
      id: string;
      title: string;
      document_type: string;
      published_at: string;
      organisation: string;
      summary: string;
      source_url: string;
      rank: number;
    }>;
    return NextResponse.json({
      ok: true,
      mode: "fts_legacy",
      note: "bm_search_documents_archive ontbreekt — gebruik legacy RPC. Pas migratie 003 toe.",
      total: rows.length,
      offset,
      limit,
      results: rows.slice(offset, offset + limit).map((r) => ({
        id: r.id,
        title: r.title,
        documentType: r.document_type,
        publishedAt: r.published_at,
        organisation: r.organisation,
        summary: r.summary,
        sourceUrl: r.source_url,
        source: null,
        monitoringArea: null,
        rank: r.rank,
        contentAvailability: "unknown",
      })),
    });
  }

  const rows = (data ?? []) as Array<{
    id: string;
    title: string;
    document_type: string;
    published_at: string;
    organisation: string;
    summary: string;
    source_url: string;
    source: string;
    monitoring_area: string;
    rank: number;
  }>;

  return NextResponse.json({
    ok: true,
    mode: "fts_archive",
    total: rows.length < limit ? offset + rows.length : offset + rows.length + 1,
    offset,
    limit,
    results: rows.map((r) => ({
      id: r.id,
      title: r.title,
      documentType: r.document_type,
      publishedAt: r.published_at,
      organisation: r.organisation,
      summary: r.summary,
      sourceUrl: r.source_url,
      source: r.source,
      monitoringArea: r.monitoring_area,
      rank: r.rank,
      contentAvailability: "indexed",
    })),
  });
}
