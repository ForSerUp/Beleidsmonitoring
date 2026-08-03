import { NextResponse } from "next/server";
import { z } from "zod";
import {
  executeArchiveBackfill,
  runSourceReconcile,
} from "@/lib/archive/jobs/runner";
import { processExtractOutbox } from "@/lib/archive/jobs/extract-text";
import {
  isArchivePipelineEnabled,
  isSourceBackfillEnabled,
} from "@/lib/archive/config";

export const runtime = "nodejs";
/** Bounded batch only — never full history in one request. */
export const maxDuration = 300;

const bodySchema = z.object({
  sourceId: z.enum([
    "tweede_kamer",
    "officiele_bekendmakingen",
    "bwb",
    "wetgevingskalender",
    "cvdr",
    "open_raadsinformatie",
    "eerste_kamer",
    "rijksoverheid",
    "internetconsultatie",
  ]),
  mode: z.enum(["backfill", "incremental", "extract", "reconcile"]).default("backfill"),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  pageBudget: z.number().int().positive().max(50).optional(),
  dryRun: z.boolean().optional(),
  streamKey: z.string().optional(),
});

/**
 * Archive worker entrypoint. Runs ONE bounded batch (pageBudget pages).
 * Cron / operators loop this until hasMore=false. Requires feature flags.
 */
export async function POST(request: Request) {
  try {
    if (!isArchivePipelineEnabled()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "ARCHIVE_PIPELINE_ENABLED staat uit. Zet de flag en pas migratie 003 toe.",
        },
        { status: 403 },
      );
    }

    const parsed = bodySchema.parse(await request.json().catch(() => ({})));

    if (parsed.mode === "reconcile") {
      const result = await runSourceReconcile(parsed.sourceId);
      return NextResponse.json(result);
    }

    if (parsed.mode === "extract") {
      const result = await processExtractOutbox({ limit: parsed.pageBudget ?? 50 });
      return NextResponse.json({ ok: true, ...result });
    }

    if (parsed.mode === "backfill" && !isSourceBackfillEnabled(parsed.sourceId)) {
      return NextResponse.json(
        {
          ok: false,
          error: `Backfill niet enabled voor ${parsed.sourceId}. Zet SOURCE_${parsed.sourceId.toUpperCase()}_BACKFILL_ENABLED=true`,
        },
        { status: 403 },
      );
    }

    const result = await executeArchiveBackfill({
      sourceId: parsed.sourceId,
      mode: parsed.mode === "incremental" ? "incremental" : "backfill",
      dateFrom: parsed.dateFrom,
      dateTo: parsed.dateTo,
      pageBudget: parsed.pageBudget,
      dryRun: parsed.dryRun,
      streamKey: parsed.streamKey,
    });

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Archive job mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    archivePipelineEnabled: isArchivePipelineEnabled(),
    usage:
      "POST { sourceId, mode: backfill|incremental|extract|reconcile, dateFrom?, pageBudget? }",
    note: "Één bounded batch per request; herhaal tot hasMore=false.",
  });
}
