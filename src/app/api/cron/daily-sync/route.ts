import { NextResponse } from "next/server";
import { syncAllSources } from "@/lib/sources/adapters";
import { syncAllEuSources } from "@/lib/sources/eu-adapters";
import { isAuthSkipped, isDemoMode } from "@/lib/supabase/config";
import {
  persistDocumentsToSupabase,
  persistEuCatalogToSupabase,
} from "@/lib/supabase/sync-documents";
import { isArchivePipelineEnabled } from "@/lib/archive/config";
import { enqueueDailyArchiveWork } from "@/lib/archive/jobs/runner";
import { canPersistToSupabase } from "@/lib/archive/persist-policy";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Server-side daily sync for production cron (Vercel, etc.).
 * When ARCHIVE_PIPELINE_ENABLED: enqueues bounded archive jobs + processes
 * a small extract outbox batch (does NOT run multi-hour backfills inline).
 * Otherwise: legacy incremental sync of all adapters.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const startedAt = new Date().toISOString();

  if (isArchivePipelineEnabled()) {
    const archive = await enqueueDailyArchiveWork();
    // Still run a bounded incremental product sync so UI stays fresh.
    const nlResults = await syncAllSources();
    const euResults = await syncAllEuSources();

    let persistWarning: string | null = null;
    if (canPersistToSupabase()) {
      const warnings: string[] = [];
      const nlDocs = nlResults.flatMap((r) => r.documents);
      if (nlDocs.length > 0) {
        const result = await persistDocumentsToSupabase(nlDocs);
        if (!result.ok) warnings.push(result.error ?? "Opslaan NL mislukt");
      }
      const euDocs = euResults.flatMap((r) => r.documents);
      const euDossiers = euResults.flatMap((r) => r.dossiers ?? []);
      if (euDocs.length > 0 || euDossiers.length > 0) {
        const result = await persistEuCatalogToSupabase(euDocs, euDossiers);
        if (!result.ok) warnings.push(result.error ?? "Opslaan EU mislukt");
      }
      if (warnings.length > 0) persistWarning = warnings.join("; ");
    } else if (!isDemoMode() && isAuthSkipped()) {
      persistWarning =
        "Persist overgeslagen: SUPABASE_SERVICE_ROLE_KEY ontbreekt of ongeldig (guest mode).";
    }

    return NextResponse.json({
      ok: true,
      mode: "archive_incremental",
      startedAt,
      completedAt: new Date().toISOString(),
      persistWarning,
      archive,
      nl: {
        sources: nlResults.length,
        documents: nlResults.reduce((sum, r) => sum + r.documents.length, 0),
      },
      eu: {
        sources: euResults.length,
        documents: euResults.reduce((sum, r) => sum + r.documents.length, 0),
      },
      note: "Bounded incremental batches per NL source + extract outbox",
    });
  }

  const nlResults = await syncAllSources();
  const euResults = await syncAllEuSources();

  let persistWarning: string | null = null;
  if (canPersistToSupabase()) {
    const warnings: string[] = [];
    const nlDocs = nlResults.flatMap((r) => r.documents);
    if (nlDocs.length > 0) {
      const result = await persistDocumentsToSupabase(nlDocs);
      if (!result.ok) {
        warnings.push(result.error ?? "Opslaan NL in Supabase mislukt");
      }
    }

    const euDocs = euResults.flatMap((r) => r.documents);
    const euDossiers = euResults.flatMap((r) => r.dossiers ?? []);
    if (euDocs.length > 0 || euDossiers.length > 0) {
      const result = await persistEuCatalogToSupabase(euDocs, euDossiers);
      if (!result.ok) {
        warnings.push(result.error ?? "Opslaan van EU-catalogus in Supabase mislukt");
      }
    }

    if (warnings.length > 0) {
      persistWarning = warnings.join("; ");
      console.warn("[cron/daily-sync] Supabase persist failed:", persistWarning);
    }
  } else if (!isDemoMode() && isAuthSkipped()) {
    persistWarning =
      "Persist overgeslagen: SUPABASE_SERVICE_ROLE_KEY ontbreekt of ongeldig (guest mode).";
  }

  const nlErrors = nlResults.filter((r) => r.status.status === "error");
  const euErrors = euResults.filter((r) => r.status.status === "error");

  return NextResponse.json({
    ok: true,
    mode: "legacy_incremental",
    startedAt,
    completedAt: new Date().toISOString(),
    persistWarning,
    nl: {
      sources: nlResults.length,
      documents: nlResults.reduce((sum, r) => sum + r.documents.length, 0),
      errors: nlErrors.map((r) => ({
        sourceId: r.sourceId,
        message: r.status.errorMessage,
      })),
    },
    eu: {
      sources: euResults.length,
      documents: euResults.reduce((sum, r) => sum + r.documents.length, 0),
      dossiers: euResults.reduce((sum, r) => sum + (r.dossiers?.length ?? 0), 0),
      errors: euErrors.map((r) => ({
        sourceId: r.sourceId,
        message: r.status.errorMessage,
      })),
    },
  });
}

/** Allow POST for manual triggering with the same auth rules. */
export async function POST(request: Request) {
  return GET(request);
}
