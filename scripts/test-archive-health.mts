/**
 * Fase A health check — validates archive pipeline + FTS + extract outbox.
 *
 * Usage: npx tsx scripts/test-archive-health.mts
 *        npm run test:archive-health
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { expandFtsQuery } from "../src/lib/search/expand-fts-query";
import { envFlag } from "../src/lib/archive/env-flags";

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
  console.error(
    "Cannot run live health checks. Unit tests still work: npm run test:archive-recall && npm run test:nl-search && npm run test:expand-fts",
  );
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

async function rpcExists(name: string, body: Record<string, unknown>): Promise<boolean> {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}

function summarizeRpcError(status: number, body: string): string {
  if (body.includes("57014") || body.includes("statement timeout")) {
    return `${status}: statement_timeout (57014)`;
  }
  if (body.includes("PGRST203")) {
    return `${status}: PGRST203 overload — apply supabase/migrations/007_fix_fts_archive_overloads.sql`;
  }
  return `${status}: ${body.slice(0, 180)}`;
}

async function rpcSearch(q: string): Promise<{ ok: boolean; count: number; ftsTotal: number | null; error?: string }> {
  const res = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      search_query: q,
      min_score: 0,
      result_limit: 5,
      result_offset: 0,
      filter_area: "NL",
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, count: 0, ftsTotal: null, error: summarizeRpcError(res.status, errText) };
  }

  const countRes = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive_count`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ search_query: q, min_score: 0, filter_area: "NL" }),
  });
  const countBody = await countRes.text();
  const ftsTotal = countRes.ok ? Number(countBody) : null;
  const data = (await res.json()) as unknown[];
  const hasBody =
    Array.isArray(data) &&
    data.length > 0 &&
    typeof (data[0] as { body_text?: unknown }).body_text === "string";
  return {
    ok: true,
    count: Array.isArray(data) ? data.length : 0,
    ftsTotal,
    error: !countRes.ok
      ? summarizeRpcError(countRes.status, countBody)
      : hasBody || !data.length
        ? undefined
        : "rows missing body_text — re-apply migration 006",
  };
}

async function main() {
  const checks: Array<{ name: string; ok: boolean; detail: string; soft?: boolean }> = [];

  const tables = [
    "bm_sources",
    "bm_documents",
    "bm_sync_runs",
    "bm_raw_records",
    "bm_outbox_events",
  ];
  for (const table of tables) {
    const count = await countTable(table);
    checks.push({
      name: `table:${table}`,
      ok: count !== null,
      detail: count === null ? "missing" : `${count} rows`,
    });
  }

  for (const source of [
    "tweede_kamer",
    "officiele_bekendmakingen",
    "bwb",
  ] as const) {
    const n = await countTable("bm_documents", `source=eq.${source}`);
    checks.push({
      name: `docs:${source}`,
      ok: n !== null,
      detail: `${n ?? 0} docs`,
      soft: true, // empty is ok before backfill
    });
  }

  // Starting an attempt on a non-existent row changes nothing and only exists
  // in the current 009 (an earlier draft had bm_enqueue_outbox only).
  const outboxOk = await rpcExists("bm_start_outbox_attempt", {
    event_id: "00000000-0000-0000-0000-000000000000",
  });
  checks.push({
    name: "rpc:bm_start_outbox_attempt",
    ok: outboxOk,
    detail: outboxOk
      ? "migration 009 applied"
      : "MISSING — apply supabase/migrations/009_outbox_integrity.sql",
  });

  const fts = await rpcSearch("Brandstoftransitie");
  checks.push({
    name: "fts_archive_rpc",
    ok: fts.ok && !fts.error,
    detail: fts.ok
      ? fts.error
        ? fts.error
        : `${fts.count} sample hits`
      : (fts.error ?? "RPC failed").includes("PGRST203")
        ? "PGRST203 overload — apply supabase/migrations/007_fix_fts_archive_overloads.sql"
        : fts.error ?? "RPC failed — apply migrations 003–007",
  });

  const ceRaw = await rpcSearch("circulaire economie");
  const ceExpandedQuery = expandFtsQuery("circulaire economie");
  const ceExpanded = await rpcSearch(ceExpandedQuery);
  const ceExpandedHits = ceExpanded.ftsTotal ?? ceExpanded.count;
  checks.push({
    name: "ce_query_hits",
    ok: Boolean(ceRaw.ok && ceExpanded.ok && !ceExpanded.error && ceExpandedHits > 0),
    detail: ceRaw.ok
      ? `raw=${ceRaw.ftsTotal ?? ceRaw.count} expanded=${ceExpandedHits} (q=${ceExpandedQuery.slice(0, 60)}…)${
          ceExpanded.error ? ` — ${ceExpanded.error}` : ceExpanded.ok ? "" : ` — ${ceExpanded.error ?? "expanded RPC failed"}`
        }`
      : ceRaw.error ?? "CE count RPC failed",
  });

  // Count RPC alone is enough to prove FTS index works even if search rows time out.
  const countOnly = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive_count`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      search_query: ceExpandedQuery,
      min_score: 0,
      filter_area: "NL",
    }),
  });
  const countBody = await countOnly.text();
  const countVal = countOnly.ok ? Number(countBody) : null;
  checks.push({
    name: "fts_count_rpc",
    ok: countOnly.ok && countVal != null && !Number.isNaN(countVal),
    detail: countOnly.ok
      ? `${countVal} CE expanded hits`
      : summarizeRpcError(countOnly.status, countBody),
  });

  const pending = await countTable(
    "bm_outbox_events",
    "status=eq.pending&event_type=eq.extract_text",
  );
  const dead = await countTable(
    "bm_outbox_events",
    "status=eq.dead&event_type=eq.extract_text",
  );
  checks.push({
    name: "extract_outbox",
    ok: pending !== null && dead !== null,
    detail: `pending=${pending ?? "?"} dead=${dead ?? "?"}${
      (pending ?? 0) > 10_000
        ? " — large backlog; drain with npm run archive:worker (Fase B)"
        : ""
    }`,
    soft: true,
  });

  const archiveOn = envFlag("ARCHIVE_PIPELINE_ENABLED", false);
  const searchOn =
    !envFlag("ARCHIVE_SEARCH_DISABLED", false) &&
    (envFlag("ARCHIVE_SEARCH_ENABLED", false) || archiveOn);
  checks.push({
    name: "ARCHIVE_PIPELINE_ENABLED",
    ok: archiveOn,
    detail: archiveOn ? "true" : "false",
  });
  checks.push({
    name: "archive_search_effective",
    ok: searchOn,
    detail: searchOn
      ? "FTS path on"
      : "off — set ARCHIVE_PIPELINE_ENABLED or ARCHIVE_SEARCH_ENABLED",
  });

  console.log("\n=== Archive health check (Track A) ===\n");
  let failed = 0;
  for (const c of checks) {
    const hardFail = !c.ok && !c.soft;
    const mark = c.ok ? "PASS" : c.soft ? "WARN" : "FAIL";
    if (hardFail) failed += 1;
    console.log(`[${mark}] ${c.name}: ${c.detail}`);
  }

  console.log("\nManual UI tests:");
  console.log("  1. /admin/sources — coverage + SyncFeed cursor");
  console.log("  2. GET /api/archive/baseline — doc counts + CE hits + outbox");
  console.log("  3. NL search — 'circulaire economie' (note X / Y index counts)");
  console.log("  4. Drain extract: npm run archive:worker -- --extractLimit=50 --loops=5");

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
