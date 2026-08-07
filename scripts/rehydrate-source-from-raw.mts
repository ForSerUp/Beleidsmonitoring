/**
 * Rehydrate bm_documents from bm_raw_records (bounded batches).
 *
 * Usage: npx tsx scripts/rehydrate-source-from-raw.mts --source=bwb --loops=20
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { rehydrateSourceFromRaw } from "../src/lib/archive/jobs/rehydrate-raw";
import { isArchivePipelineEnabled } from "../src/lib/archive/config";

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

async function main() {
  if (!isArchivePipelineEnabled()) {
    console.error("ARCHIVE_PIPELINE_ENABLED is not true");
    process.exit(1);
  }

  const sourceId = arg("source") ?? "bwb";
  const batchSize = arg("batchSize") ? Number(arg("batchSize")) : 50;
  const loops = arg("loops") ? Number(arg("loops")) : 10;
  let offset = arg("offset") ? Number(arg("offset")) : 0;

  for (let i = 0; i < loops; i += 1) {
    const result = await rehydrateSourceFromRaw({
      sourceId,
      batchSize,
      offset,
    });
    console.log(JSON.stringify({ loop: i + 1, offset, ...result }));
    if (!result.ok || !result.hasMore) break;
    offset += batchSize;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
