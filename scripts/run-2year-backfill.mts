/**
 * Bounded 2-year backfill orchestrator — one source, one month window per batch.
 *
 * Usage:
 *   npx tsx scripts/run-2year-backfill.mts --source=tweede_kamer --maxBatches=10
 *   npx tsx scripts/run-2year-backfill.mts --source=tweede_kamer --canary
 *
 * Requires ARCHIVE_PIPELINE_ENABLED=true and SOURCE_<ID>_BACKFILL_ENABLED=true.
 * Loops externally until hasMore=false for each window.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { executeArchiveBackfill } from "../src/lib/archive/jobs/runner";
import { NL_BACKFILL_SOURCE_ORDER } from "../src/lib/archive/config";

function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let value = t.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(resolve(process.cwd(), ".env"));
loadEnvFile(resolve(process.cwd(), ".env.local"));

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const NL_BACKFILL_ORDER = NL_BACKFILL_SOURCE_ORDER;

function twoYearsAgoIso(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 2);
  return d.toISOString().slice(0, 10);
}

function monthEnd(isoMonth: string): string {
  const [y, m] = isoMonth.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  return last.toISOString().slice(0, 10);
}

function* monthWindows(from: string, to: string): Generator<{ from: string; to: string }> {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    const monthKey = `${y}-${m}`;
    yield { from: `${monthKey}-01`, to: monthEnd(monthKey) };
    cursor = new Date(Date.UTC(y, cursor.getUTCMonth() + 1, 1));
  }
}

async function backfillWindow(
  sourceId: string,
  dateFrom: string,
  dateTo: string,
  pageBudget: number,
  maxBatches: number,
) {
  let batches = 0;
  let hasMore = true;
  let ok = true;
  let lastMessage: string | undefined;
  while (hasMore && batches < maxBatches) {
    const result = await executeArchiveBackfill({
      sourceId,
      mode: "backfill",
      dateFrom,
      dateTo,
      pageBudget,
    });
    batches += 1;
    console.log(
      JSON.stringify({
        window: `${dateFrom}..${dateTo}`,
        batch: batches,
        ok: result.ok,
        imported: result.imported,
        hasMore: result.hasMore,
        message: result.message,
      }),
    );
    if (result.windowTooLarge) {
      return { batches, hasMore: true, ok: true, lastMessage: result.message, tooLarge: true };
    }
    if (!result.ok) {
      ok = false;
      lastMessage = result.message;
      break;
    }
    hasMore = result.hasMore;
  }
  return { batches, hasMore, ok, lastMessage, tooLarge: false };
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Backfill one window; when the source has more records in it than it can
 * page through (KOOP SRU: 10,000), split it in two by date and do each half.
 * A single day that is still too large cannot be fetched completely: stop.
 */
async function backfillRange(
  sourceId: string,
  from: string,
  to: string,
  pageBudget: number,
  maxBatches: number,
): Promise<{ hasMore: boolean; ok: boolean; lastMessage?: string; window: string }> {
  const result = await backfillWindow(sourceId, from, to, pageBudget, maxBatches);
  if (!result.tooLarge) return { ...result, window: `${from}..${to}` };
  if (from === to) {
    return {
      hasMore: true,
      ok: false,
      lastMessage: `Eén dag (${from}) is al te groot voor de bron: ${result.lastMessage}`,
      window: `${from}..${to}`,
    };
  }
  const days = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
  );
  const leftEnd = addDays(from, Math.floor(days / 2));
  console.log(JSON.stringify({ split: `${from}..${to}`, into: [`${from}..${leftEnd}`, `${addDays(leftEnd, 1)}..${to}`] }));
  const left = await backfillRange(sourceId, from, leftEnd, pageBudget, maxBatches);
  if (!left.ok || left.hasMore) return left;
  return backfillRange(sourceId, addDays(leftEnd, 1), to, pageBudget, maxBatches);
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const sourceId = arg("source");
  const singleMonth = arg("month");
  const canary = hasFlag("canary");
  // Canary defaults stay small so one source failure / rate-limit cannot
  // balloon into a multi-hour full-window run. Override with --maxBatches / --pageBudget.
  const pageBudget = arg("pageBudget")
    ? Number(arg("pageBudget"))
    : canary
      ? 2
      : 5;
  const maxBatches = arg("maxBatches")
    ? Number(arg("maxBatches"))
    : canary
      ? 3
      : 20;
  const from = canary
    ? daysAgoIso(90)
    : (arg("from") ?? twoYearsAgoIso());
  const to = arg("to") ?? new Date().toISOString().slice(0, 10);

  if (canary) {
    console.log(
      JSON.stringify({
        mode: "canary",
        from,
        to,
        pageBudget,
        maxBatches,
        note: "90-day window; continue full 2y only after health + baseline look good",
      }),
    );
  }

  const sources = sourceId ? [sourceId] : [...NL_BACKFILL_ORDER];

  for (const id of sources) {
    console.log(`\n=== Backfill ${id} (${from} → ${to}) ===\n`);
    const windows = singleMonth
      ? [{ from: `${singleMonth}-01`, to: monthEnd(singleMonth) }]
      : [...monthWindows(from, to)];

    for (const window of windows) {
      const { hasMore, ok, lastMessage, window: reached } = await backfillRange(
        id,
        window.from,
        window.to,
        pageBudget,
        maxBatches,
      );
      if (!ok) {
        console.error(
          JSON.stringify({
            stopped: true,
            window: reached,
            reason: lastMessage ?? "batch ok:false",
            note: "Stopdrempel: geen volgende maanden tot retry slaagt",
          }),
        );
        process.exit(2);
      }
      if (hasMore) {
        console.log(
          `Window ${reached} incomplete — rerun with same args to continue.`,
        );
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
