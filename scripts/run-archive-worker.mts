/**
 * Dedicated archive worker loop — extract outbox + optional incremental sync.
 *
 * Usage:
 *   npx tsx scripts/run-archive-worker.mts --extractLimit=100 --loops=20
 *   npx tsx scripts/run-archive-worker.mts --incremental --source=tweede_kamer
 *
 * Requires ARCHIVE_PIPELINE_ENABLED=true.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { processExtractOutbox } from "../src/lib/archive/jobs/extract-text";
import { executeArchiveBackfill } from "../src/lib/archive/jobs/runner";
import {
  getArchiveWorkerExtractLimit,
  isArchivePipelineEnabled,
} from "../src/lib/archive/config";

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
  if (!isArchivePipelineEnabled()) {
    console.error("ARCHIVE_PIPELINE_ENABLED is not true");
    process.exit(1);
  }

  const loops = arg("loops") ? Number(arg("loops")) : 10;
  const extractLimit = arg("extractLimit")
    ? Number(arg("extractLimit"))
    : getArchiveWorkerExtractLimit();
  const sleepMs = arg("sleepMs") ? Number(arg("sleepMs")) : 2000;
  const incremental = hasFlag("incremental");
  const sourceId = arg("source") ?? "tweede_kamer";
  const pageBudget = arg("pageBudget") ? Number(arg("pageBudget")) : 5;
  const rehydrateSource = arg("rehydrate");

  for (let i = 0; i < loops; i += 1) {
    if (rehydrateSource) {
      const { rehydrateSourceFromRaw } = await import(
        "../src/lib/archive/jobs/rehydrate-raw"
      );
      const offset = (arg("offset") ? Number(arg("offset")) : 0) + i * 50;
      const rehydrate = await rehydrateSourceFromRaw({
        sourceId: rehydrateSource,
        batchSize: extractLimit,
        offset,
      });
      console.log(
        JSON.stringify({
          loop: i + 1,
          phase: "rehydrate",
          sourceId: rehydrateSource,
          ...rehydrate,
        }),
      );
      if (!rehydrate.hasMore) break;
      continue;
    }

    if (incremental) {
      const sync = await executeArchiveBackfill({
        sourceId,
        mode: "incremental",
        pageBudget,
      });
      console.log(
        JSON.stringify({
          loop: i + 1,
          phase: "incremental",
          sourceId,
          ok: sync.ok,
          imported: sync.imported,
          hasMore: sync.hasMore,
        }),
      );
    }

    const extract = await processExtractOutbox({ limit: extractLimit });
    console.log(
      JSON.stringify({
        loop: i + 1,
        phase: "extract",
        ...extract,
      }),
    );

    if (extract.processed === 0 && !incremental) {
      console.log("Extract outbox empty — stopping.");
      break;
    }

    if (i + 1 < loops) {
      await new Promise((resolveSleep) => setTimeout(resolveSleep, sleepMs));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
