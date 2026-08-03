/**
 * Operator tool: run one bounded archive backfill batch.
 *
 * Usage:
 *   npx tsx scripts/run-archive-backfill.mts --source=tweede_kamer --dateFrom=2024-01-01
 *   npx tsx scripts/run-archive-backfill.mts --source=officiele_bekendmakingen --pageBudget=5 --dryRun
 *   npx tsx scripts/run-archive-backfill.mts --mode=extract --pageBudget=50
 *
 * Loads `.env` / `.env.local` into process.env (script is outside Next.js).
 * Requires ARCHIVE_PIPELINE_ENABLED=true and SOURCE_<ID>_BACKFILL_ENABLED=true
 * for backfill mode. Does NOT run unbounded history in one process — loop externally.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { executeArchiveBackfill } from "../src/lib/archive/jobs/runner";
import { processExtractOutbox } from "../src/lib/archive/jobs/extract-text";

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

async function main() {
  const mode =
    (arg("mode") as "backfill" | "incremental" | "extract" | undefined) ??
    "backfill";
  const pageBudget = arg("pageBudget") ? Number(arg("pageBudget")) : 5;

  if (mode === "extract") {
    console.log("Starting bounded extract outbox batch", { pageBudget });
    const result = await processExtractOutbox({ limit: pageBudget });
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
    return;
  }

  const sourceId = arg("source");
  if (!sourceId) {
    console.error(
      "Missing --source=tweede_kamer|officiele_bekendmakingen|bwb|wetgevingskalender|cvdr|...",
    );
    process.exit(1);
  }

  const dateFrom = arg("dateFrom");
  const dateTo = arg("dateTo");
  const dryRun = hasFlag("dryRun");

  console.log("Starting bounded archive batch", {
    sourceId,
    mode,
    dateFrom,
    dateTo,
    pageBudget,
    dryRun,
  });

  const result = await executeArchiveBackfill({
    sourceId,
    mode,
    dateFrom,
    dateTo,
    pageBudget,
    dryRun,
  });

  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(2);
  if (result.hasMore) {
    console.log(
      "hasMore=true — run again (or schedule) to continue from checkpoint.",
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
