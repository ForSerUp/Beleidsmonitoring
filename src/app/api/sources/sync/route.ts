import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAllSourceStatuses,
  getSyncFeedCursorInfo,
  syncAllSources,
  syncSource,
} from "@/lib/sources/adapters";
import {
  getAllEuSourceStatuses,
  isLiveEuSource,
  syncAllEuSources,
  syncEuSource,
} from "@/lib/sources/eu-adapters";
import { getEuIngestionSummary, getEuSourceSyncStats } from "@/lib/eu/sync-stats";
import type { Document, DocumentSource, LegislativeDossier } from "@/lib/types";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import {
  persistDocumentsToSupabase,
  persistEuCatalogToSupabase,
} from "@/lib/supabase/sync-documents";
import { computeAllCoverageMetrics, loadSourceRegistry } from "@/lib/archive/coverage";
import { isArchivePipelineEnabled } from "@/lib/archive/config";

export const runtime = "nodejs";

/** Best-effort NL persistence; never blocks the sync response on failure. */
async function persistIfLive(documents: Document[]): Promise<string | null> {
  if (isDemoMode() || isAuthSkipped() || documents.length === 0) return null;
  const result = await persistDocumentsToSupabase(documents);
  if (!result.ok) {
    console.warn("[sync] Supabase persist failed:", result.error);
    return result.error ?? "Opslaan in Supabase mislukt";
  }
  return null;
}

/** Best-effort EU docs + dossiers persistence. */
async function persistEuIfLive(
  documents: Document[],
  dossiers: LegislativeDossier[],
): Promise<string | null> {
  if (isDemoMode() || isAuthSkipped()) return null;
  if (documents.length === 0 && dossiers.length === 0) return null;
  const result = await persistEuCatalogToSupabase(documents, dossiers);
  if (!result.ok) {
    console.warn("[sync] EU Supabase persist failed:", result.error);
    return result.error ?? "Opslaan van EU-catalogus in Supabase mislukt";
  }
  return null;
}

const NL_SOURCE_IDS = [
  "tweede_kamer",
  "eerste_kamer",
  "officiele_bekendmakingen",
  "internetconsultatie",
  "rijksoverheid",
  "bwb",
  "wetgevingskalender",
  "cvdr",
  "open_raadsinformatie",
  "demo",
  "all",
] as const;

const EU_SOURCE_IDS = [
  "commission_work_programme",
  "have_your_say",
  "eur_lex",
  "cellar",
  "ep_legislative_observatory",
  "ep_open_data",
  "council_register",
  "delegated_acts_register",
  "comitology_register",
  "official_journal",
] as const;

const syncSchema = z.object({
  sourceId: z
    .enum([...NL_SOURCE_IDS, ...EU_SOURCE_IDS, "all_eu"])
    .default("all"),
  dateFrom: z.string().optional(),
  since: z.string().optional(),
  historical: z.boolean().optional(),
  // Align with EU_SYNC_HARD_MAX_PAGES_CEILING (40) in history-config.
  maxPages: z.number().int().positive().max(40).optional(),
  page: z.number().int().positive().optional(),
});

export async function GET() {
  const [coverage, registry] = await Promise.all([
    computeAllCoverageMetrics().catch(() => []),
    loadSourceRegistry().catch(() => []),
  ]);

  return NextResponse.json({
    sources: getAllSourceStatuses(),
    euSources: getAllEuSourceStatuses(),
    euIngestion: getEuIngestionSummary(),
    euSourceStats: getEuSourceSyncStats(),
    syncFeedCursor: getSyncFeedCursorInfo(),
    archivePipelineEnabled: isArchivePipelineEnabled(),
    coverage,
    registry,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = syncSchema.parse(body);

    if (parsed.sourceId === "all") {
      const results = await syncAllSources({
        dateFrom: parsed.dateFrom,
        since: parsed.since,
        historical: parsed.historical,
        page: parsed.page,
      });
      const persistWarning = await persistIfLive(
        results.flatMap((result) => result.documents),
      );
      return NextResponse.json({
        ok: true,
        persistWarning,
        results: results.map((result) => ({
          sourceId: result.sourceId,
          imported: result.imported,
          status: result.status,
          documents: result.documents,
          sampleTitles: result.documents.slice(0, 3).map((doc) => doc.title),
        })),
      });
    }

    if (parsed.sourceId === "all_eu") {
      const results = await syncAllEuSources({
        dateFrom: parsed.dateFrom,
        since: parsed.since,
        historical: parsed.historical,
        maxPages: parsed.maxPages,
        page: parsed.page,
      });
      const documents = results.flatMap((result) => result.documents);
      const dossiers = results.flatMap((result) => result.dossiers ?? []);
      const persistWarning = await persistEuIfLive(documents, dossiers);
      return NextResponse.json({
        ok: true,
        persistWarning,
        results: results.map((result) => ({
          sourceId: result.sourceId,
          imported: result.imported,
          status: result.status,
          documents: result.documents,
          dossiers: result.dossiers,
          sampleTitles: result.documents.slice(0, 3).map((doc) => doc.title),
        })),
      });
    }

    const sourceId = parsed.sourceId as DocumentSource;

    if ((EU_SOURCE_IDS as readonly string[]).includes(sourceId)) {
      if (!isLiveEuSource(sourceId)) {
        return NextResponse.json(
          {
            ok: false,
            error: "Deze Europese bron is nog niet gekoppeld.",
          },
          { status: 400 },
        );
      }
      const result = await syncEuSource(sourceId, {
        dateFrom: parsed.dateFrom,
        since: parsed.since,
        historical: parsed.historical,
        maxPages: parsed.maxPages,
        page: parsed.page,
      });
      const persistWarning = await persistEuIfLive(
        result.documents,
        result.dossiers ?? [],
      );
      return NextResponse.json({
        ok: true,
        persistWarning,
        sourceId: result.sourceId,
        imported: result.imported,
        status: result.status,
        documents: result.documents,
        dossiers: result.dossiers,
        sampleTitles: result.documents.slice(0, 5).map((doc) => doc.title),
      });
    }

    // Pass since + dateFrom to NL connectors (was dateFrom-only).
    const result = await syncSource(sourceId, {
      dateFrom: parsed.dateFrom,
      since: parsed.since ?? parsed.dateFrom,
      page: parsed.page,
      historical: parsed.historical,
    });
    const persistWarning = await persistIfLive(result.documents);

    return NextResponse.json({
      ok: true,
      persistWarning,
      sourceId: result.sourceId,
      imported: result.imported,
      status: result.status,
      documents: result.documents,
      sampleTitles: result.documents.slice(0, 5).map((doc) => doc.title),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Synchronisatie mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
