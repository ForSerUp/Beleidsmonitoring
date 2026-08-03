/**
 * Fase 1 health check — validates archive pipeline state without starting jobs.
 *
 * Usage: npx tsx scripts/test-archive-health.mts
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  Prefer: "count=exact",
};

async function countTable(table: string, filter?: string): Promise<number | null> {
  const qs = filter ? `?${filter}&select=id&limit=1` : "?select=id&limit=1";
  const res = await fetch(`${url}/rest/v1/${table}${qs}`, { headers });
  if (!res.ok) return null;
  const range = res.headers.get("content-range");
  if (!range) return 0;
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

async function rpcSearch(q: string): Promise<{ ok: boolean; count: number }> {
  const res = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ search_query: q, min_score: 0, result_limit: 5, result_offset: 0 }),
  });
  if (!res.ok) return { ok: false, count: 0 };
  const data = (await res.json()) as unknown[];
  return { ok: true, count: Array.isArray(data) ? data.length : 0 };
}

async function main() {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

  const tables = ["bm_sources", "bm_documents", "bm_sync_runs", "bm_raw_records"];
  for (const table of tables) {
    const count = await countTable(table);
    checks.push({
      name: `table:${table}`,
      ok: count !== null,
      detail: count === null ? "missing" : `${count} rows`,
    });
  }

  const tkCount = await countTable("bm_documents", "source=eq.tweede_kamer");
  checks.push({
    name: "tk_documents",
    ok: (tkCount ?? 0) > 0,
    detail: `${tkCount ?? 0} TK docs`,
  });

  const fts = await rpcSearch("Brandstoftransitie");
  checks.push({
    name: "fts_archive_rpc",
    ok: fts.ok,
    detail: fts.ok ? `${fts.count} sample hits` : "RPC failed",
  });

  const archiveOn = process.env.ARCHIVE_PIPELINE_ENABLED === "true";
  checks.push({
    name: "ARCHIVE_PIPELINE_ENABLED",
    ok: archiveOn,
    detail: archiveOn ? "true" : "false",
  });

  console.log("\n=== Archive health check ===\n");
  let failed = 0;
  for (const c of checks) {
    const mark = c.ok ? "PASS" : "FAIL";
    if (!c.ok) failed += 1;
    console.log(`[${mark}] ${c.name}: ${c.detail}`);
  }

  console.log("\nManual UI tests:");
  console.log("  1. /admin/sources — coverage + SyncFeed cursor");
  console.log("  2. Document detail — Roadmap Brandstoftransitie Zeevaart");
  console.log("  3. NL search — same title (note cache vs archive mode)");

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
