/**
 * Parallel sharded raw purge for officiele_bekendmakingen.
 * Usage: npx tsx scripts/purge-oep-raw-shards.mts [--shards=4] [--batch=100]
 */
import { readFileSync, existsSync } from "node:fs";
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

const shardsArg = Number(
  process.argv.find((a) => a.startsWith("--shards="))?.split("=")[1] ?? "4",
);
const batchArg = Number(
  process.argv.find((a) => a.startsWith("--batch="))?.split("=")[1] ?? "100",
);

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function countRaw(): Promise<number> {
  const res = await fetch(
    `${url}/rest/v1/bm_raw_records?source_id=eq.${SOURCE}`,
    { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } },
  );
  const cr = res.headers.get("content-range");
  const m = cr?.match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : -1;
}

async function rpcShard(
  shard: number,
  shards: number,
  batch: number,
): Promise<{ n: number; ms: number; status: number }> {
  const t0 = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}/rest/v1/rpc/_purge_oep_raw_chunk_shard`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        batch_size: batch,
        shard,
        shards,
      }),
      signal: ac.signal,
    });
    const text = await res.text();
    const ms = Date.now() - t0;
    if (!res.ok) return { n: -res.status, ms, status: res.status };
    return { n: Number(text), ms, status: res.status };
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

async function drainShard(shard: number, shards: number, startBatch: number) {
  let total = 0;
  let batch = startBatch;
  let fails = 0;
  for (;;) {
    const { n, ms, status } = await rpcShard(shard, shards, batch);
    if (n > 0) {
      total += n;
      fails = 0;
      if (total % 500 === 0 || n < batch) {
        console.log(
          `  shard${shard}: total=${total} last=${n} batch=${batch} ms=${ms}`,
        );
      }
      if (n < batch) break;
      continue;
    }
    if (n === 0) break;
    fails += 1;
    console.warn(
      `  shard${shard}: fail status=${status} batch=${batch} ms=${ms}`,
    );
    if (batch > 10) batch = Math.max(10, Math.floor(batch / 2));
    if (fails >= 12) throw new Error(`shard${shard} too many fails`);
    await sleep(1000 * Math.min(fails, 5));
  }
  console.log(`  shard${shard}: done ${total}`);
  return total;
}

async function main() {
  const shards = Number.isFinite(shardsArg) && shardsArg > 0 ? shardsArg : 4;
  const batch = Number.isFinite(batchArg) && batchArg > 0 ? batchArg : 100;
  console.log(
    `=== PURGE OEP RAW SHARDS source=${SOURCE} shards=${shards} batch=${batch} ===`,
  );
  const before = await countRaw();
  console.log("BEFORE raw=", before);

  const totals = await Promise.all(
    Array.from({ length: shards }, (_, shard) =>
      drainShard(shard, shards, batch),
    ),
  );
  const after = await countRaw();
  console.log(
    JSON.stringify({
      deleted_by_shard: totals,
      deleted_sum: totals.reduce((a, b) => a + b, 0),
      before,
      after,
    }),
  );
  if (after > 0) {
    console.error("WARN raw residual", after);
    process.exit(2);
  }
  console.log("OK: raw purged");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
