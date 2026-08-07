import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/admin";
import { isArchiveSearchEnabled } from "@/lib/archive/config";
import { bodyLooksSubstantive } from "@/lib/archive/text-quality";
import { search as localSearch } from "@/lib/data/repository";
import { expandFtsQuery } from "@/lib/search/expand-fts-query";

export const runtime = "nodejs";

const querySchema = z.object({
  q: z.string().default(""),
  source: z.string().optional(),
  area: z.enum(["NL", "EU"]).optional(),
  limit: z.coerce.number().int().positive().max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  minScore: z.coerce.number().min(0).default(0),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  orgs: z.string().optional(),
});

function toFilterDateFrom(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  return value.includes("T") ? value : `${value}T00:00:00.000Z`;
}

function toFilterDateTo(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  return value.includes("T") ? value : `${value}T23:59:59.999Z`;
}

function parseOrganisationFilter(value: string | undefined): string[] | null {
  if (!value?.trim()) return null;
  const orgs = value.split("|").map((item) => item.trim()).filter(Boolean);
  return orgs.length > 0 ? orgs : null;
}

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
    dateFrom: url.searchParams.get("dateFrom") ?? undefined,
    dateTo: url.searchParams.get("dateTo") ?? undefined,
    orgs: url.searchParams.get("orgs") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.message },
      { status: 400 },
    );
  }

  const {
    q,
    source,
    area,
    limit,
    offset,
    minScore,
    dateFrom,
    dateTo,
    orgs,
  } = parsed.data;
  const filterDateFrom = toFilterDateFrom(dateFrom);
  const filterDateTo = toFilterDateTo(dateTo);
  const filterOrganisations = parseOrganisationFilter(orgs);

  const archiveOn = isArchiveSearchEnabled();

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
      note: !q.trim()
        ? "Lege query — lokale cache."
        : "Archive search uit (ARCHIVE_SEARCH_DISABLED of pipeline uit) — lokale cache (max ~3000).",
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
        bodyText: r.document.bodyText?.slice(0, 2000) ?? "",
        sourceUrl: r.document.sourceUrl,
        source: r.document.source,
        monitoringArea: r.document.monitoringArea ?? "NL",
        rank: r.contextScore,
        contentAvailability: bodyLooksSubstantive(r.document.bodyText)
          ? "text"
          : r.document.bodyText
            ? "metadata"
            : "none",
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

  const expandedQuery = expandFtsQuery(q);

  const countArgs = {
    search_query: expandedQuery,
    min_score: minScore,
    filter_source: source ?? null,
    filter_area: area ?? null,
    filter_date_from: filterDateFrom,
    filter_date_to: filterDateTo,
    filter_organisations: filterOrganisations,
  };

  const countResult = await supabase.rpc(
    "bm_search_documents_archive_count",
    countArgs,
  );
  const ftsTotal =
    countResult.error || countResult.data == null
      ? null
      : Number(countResult.data);

  const { data, error } = await supabase.rpc("bm_search_documents_archive", {
    ...countArgs,
    result_limit: limit,
    result_offset: offset,
  });

  if (error) {
    // Fallback to older RPC if migration 003/004 not applied yet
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
      note: "bm_search_documents_archive ontbreekt of overloaded (PGRST203) — legacy RPC. Pas migratie 007 toe.",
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
    body_text?: string;
    source_url: string;
    source: string;
    monitoring_area: string;
    rank: number;
  }>;

  const resolvedTotal =
    ftsTotal ?? (rows.length < limit ? offset + rows.length : null);
  const hasMoreInIndex =
    resolvedTotal != null
      ? offset + rows.length < resolvedTotal
      : rows.length >= limit;

  return NextResponse.json({
    ok: true,
    mode: "fts_archive",
    ftsQuery: expandedQuery,
    ftsTotal: resolvedTotal,
    hasMoreInIndex,
    total: resolvedTotal ?? offset + rows.length,
    offset,
    limit,
    results: rows.map((r) => ({
      id: r.id,
      title: r.title,
      documentType: r.document_type,
      publishedAt: r.published_at,
      organisation: r.organisation,
      summary: r.summary,
      bodyText: r.body_text ?? "",
      sourceUrl: r.source_url,
      source: r.source,
      monitoringArea: r.monitoring_area,
      rank: r.rank,
      contentAvailability: bodyLooksSubstantive(r.body_text)
        ? "text"
        : r.body_text?.trim()
          ? "metadata"
          : "indexed",
    })),
  });
}
