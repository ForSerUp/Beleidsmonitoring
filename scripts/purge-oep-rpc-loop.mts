/**
 * Finish OEP purge via SECURITY DEFINER chunk RPCs.
 * Requires: _purge_oep_raw_chunk / _purge_oep_docs_chunk / _purge_oep_runs_chunk
 *
 * Usage: npx tsx scripts/purge-oep-rpc-loop.mts
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SOURCE = "officiele_bekendmakingen";
const FETCH_TIMEOUT_MS = 90_000;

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
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase env");
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function countExact(pathAndQuery: string): Promise<number> {
  const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
    method: "HEAD",
    headers: { ...headers, Prefer: "count=exact" },
  });
  const cr = res.headers.get("content-range");
  if (!cr) return -1;
  const m = cr.match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : -1;
}

async function rpcChunk(
  fn: string,
  batchSize: number,
): Promise<{ n: number; ms: number; status: number }> {
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ batch_size: batchSize }),
      signal: ac.signal,
    });
    const text = await res.text();
    const ms = Date.now() - t0;
    if (!res.ok) {
      return { n: -res.status, ms, status: res.status };
    }
    let n = Number(text);
    if (!Number.isFinite(n)) {
      try {
        n = Number(JSON.parse(text));
      } catch {
        throw new Error(`bad rpc payload ${fn}: ${text.slice(0, 200)}`);
      }
    }
    return { n, ms, status: res.status };
  } catch (e) {
    const ms = Date.now() - t0;
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("abort") || msg.includes("AbortError")) {
      return { n: -408, ms, status: 408 };
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function drainAdaptive(
  label: string,
  fn: string,
  startBatch: number,
  minBatch = 10,
): Promise<number> {
  let total = 0;
  let batch = startBatch;
  let consecutiveFails = 0;

  for (;;) {
    const { n, ms, status } = await rpcChunk(fn, batch);

    if (n > 0) {
      total += n;
      consecutiveFails = 0;
      console.log(
        `  ${label}: total=${total} last=${n} batch=${batch} ms=${ms}`,
      );
      // slowly grow batch if healthy
      if (ms < 20_000 && batch < startBatch) {
        batch = Math.min(startBatch, batch * 2);
      }
      if (n < batch) break;
      await sleep(20);
      continue;
    }

    if (n === 0) break;

    // timeout / 5xx → shrink batch and retry
    consecutiveFails += 1;
    console.warn(
      `  ${label}: fail status=${status} batch=${batch} ms=${ms} fails=${consecutiveFails}`,
    );
    if (batch > minBatch) {
      batch = Math.max(minBatch, Math.floor(batch / 2));
      console.warn(`  ${label}: shrink batch → ${batch}`);
    }
    if (consecutiveFails >= 12) {
      throw new Error(`${label} failed ${consecutiveFails} times; aborting`);
    }
    await sleep(1500 * Math.min(consecutiveFails, 6));
  }

  console.log(`  ${label}: done ${total}`);
  return total;
}

async function main() {
  console.log(`=== PURGE OEP RPC LOOP source=${SOURCE} ===`);
  console.log(`started=${new Date().toISOString()} fetchTimeoutMs=${FETCH_TIMEOUT_MS}`);
  const before = {
    versions: await countExact(`bm_document_versions?source_id=eq.${SOURCE}`),
    raw_records: await countExact(`bm_raw_records?source_id=eq.${SOURCE}`),
    documents: await countExact(`bm_documents?source=eq.${SOURCE}`),
    sync_runs: await countExact(`bm_sync_runs?source_id=eq.${SOURCE}`),
    checkpoints: await countExact(`bm_sync_checkpoints?source_id=eq.${SOURCE}`),
  };
  console.log("BEFORE", JSON.stringify(before));

  const deletedDocs =
    before.documents === 0
      ? 0
      : await drainAdaptive("docs", "_purge_oep_docs_chunk", 200);
  if (before.documents === 0) console.log("  docs: skip (already 0)");

  // Raw payloads are heavy; start small and adapt.
  const deletedRaw =
    before.raw_records === 0
      ? 0
      : await drainAdaptive("raw", "_purge_oep_raw_chunk", 100, 10);
  if (before.raw_records === 0) console.log("  raw: skip (already 0)");

  const deletedRuns =
    before.sync_runs === 0
      ? 0
      : await drainAdaptive("runs", "_purge_oep_runs_chunk", 100, 10);
  if (before.sync_runs === 0) console.log("  runs: skip (already 0)");

  const after = {
    versions: await countExact(`bm_document_versions?source_id=eq.${SOURCE}`),
    raw_records: await countExact(`bm_raw_records?source_id=eq.${SOURCE}`),
    documents: await countExact(`bm_documents?source=eq.${SOURCE}`),
    sync_runs: await countExact(`bm_sync_runs?source_id=eq.${SOURCE}`),
    checkpoints: await countExact(`bm_sync_checkpoints?source_id=eq.${SOURCE}`),
  };
  const tkDocs = await countExact(`bm_documents?source=eq.tweede_kamer`);
  const bwbDocs = await countExact(`bm_documents?source=eq.bwb`);

  const report = {
    source: SOURCE,
    finished: new Date().toISOString(),
    before,
    deleted: {
      bm_raw_records: deletedRaw,
      bm_documents: deletedDocs,
      bm_sync_runs: deletedRuns,
    },
    after,
    sanity_other_sources: {
      tweede_kamer_documents: tkDocs,
      bwb_documents: bwbDocs,
    },
  };
  writeFileSync(
    resolve(process.cwd(), "polpo-oep-purge-report.json"),
    JSON.stringify(report, null, 2),
    "utf8",
  );
  console.log(JSON.stringify(report, null, 2));

  const left = Object.values(after).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (left > 0) {
    console.error("WARN residual OEP rows remain");
    process.exit(2);
  }
  console.log("OK: OEP purged");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
