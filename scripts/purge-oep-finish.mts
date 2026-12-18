/**
 * Finish OEP purge after versions/outbox already cleared.
 * Chunked REST deletes for raw_records → documents → sync_runs.
 * Usage: npx tsx scripts/purge-oep-finish.mts
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SOURCE = "officiele_bekendmakingen";
const BATCH = 100;
const DEL_CHUNK = 50;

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

const baseHeaders = {
  apikey: key,
  Authorization: `Bearer ${key}`,
};

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function countExact(pathAndQuery: string): Promise<number> {
  const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
    method: "HEAD",
    headers: { ...baseHeaders, Prefer: "count=exact" },
  });
  const cr = res.headers.get("content-range");
  if (!cr) return -1;
  const m = cr.match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : -1;
}

async function fetchJson<T>(
  pathAndQuery: string,
  init: RequestInit = {},
  attempts = 10,
): Promise<{ ok: boolean; status: number; data: T; text: string }> {
  let lastText = "";
  let lastStatus = 0;
  for (let a = 1; a <= attempts; a++) {
    const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      ...init,
      headers: {
        ...baseHeaders,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    lastStatus = res.status;
    lastText = await res.text();
    if (res.ok) {
      let data = null as T;
      try {
        data = lastText ? (JSON.parse(lastText) as T) : (null as T);
      } catch {
        data = null as T;
      }
      return { ok: true, status: res.status, data, text: lastText };
    }
    if (
      res.status === 504 ||
      res.status === 502 ||
      res.status === 500 ||
      res.status === 570 ||
      lastText.includes("57014") ||
      lastText.includes("statement timeout")
    ) {
      console.warn(
        `  retry ${a}/${attempts} status=${res.status} ${pathAndQuery.slice(0, 80)}`,
      );
      await sleep(1500 * a);
      continue;
    }
    break;
  }
  return { ok: false, status: lastStatus, data: null as T, text: lastText };
}

async function deleteBatched(
  table: string,
  filter: string,
  batch = BATCH,
): Promise<number> {
  let total = 0;
  for (;;) {
    const q = `${table}?select=id&${filter}&limit=${batch}&order=id.asc`;
    const { ok, data, text, status } = await fetchJson<Array<{ id: string }>>(q);
    if (!ok) throw new Error(`select ${table} ${status}: ${text.slice(0, 300)}`);
    const ids = (data ?? []).map((r) => r.id);
    if (!ids.length) break;

    for (let i = 0; i < ids.length; i += DEL_CHUNK) {
      const slice = ids.slice(i, i + DEL_CHUNK);
      let deleted = false;
      for (let attempt = 1; attempt <= 8 && !deleted; attempt++) {
        const delQ = `${table}?id=in.(${slice.join(",")})`;
        const del = await fetchJson(delQ, {
          method: "DELETE",
          headers: { Prefer: "return=minimal" },
        });
        if (del.ok) {
          deleted = true;
          total += slice.length;
        } else if (attempt === 8) {
          throw new Error(
            `delete ${table} ${del.status}: ${del.text.slice(0, 400)}`,
          );
        } else {
          // shrink further on timeout pressure
          if (slice.length > 10 && attempt >= 3) {
            for (const id of slice) {
              const one = await fetchJson(`${table}?id=eq.${id}`, {
                method: "DELETE",
                headers: { Prefer: "return=minimal" },
              });
              if (!one.ok) {
                throw new Error(
                  `delete one ${table} ${one.status}: ${one.text.slice(0, 200)}`,
                );
              }
              total += 1;
            }
            deleted = true;
          } else {
            await sleep(1000 * attempt);
          }
        }
      }
    }

    if (total % 1000 === 0 || ids.length < batch) {
      console.log(`  ${table}: ${total}`);
    }
    await sleep(20);
  }
  console.log(`  ${table}: done ${total}`);
  return total;
}

async function main() {
  console.log(`=== PURGE OEP FINISH source=${SOURCE} ===`);
  const before = {
    versions: await countExact(`bm_document_versions?source_id=eq.${SOURCE}`),
    raw_records: await countExact(`bm_raw_records?source_id=eq.${SOURCE}`),
    documents: await countExact(`bm_documents?source=eq.${SOURCE}`),
    sync_runs: await countExact(`bm_sync_runs?source_id=eq.${SOURCE}`),
    checkpoints: await countExact(`bm_sync_checkpoints?source_id=eq.${SOURCE}`),
  };
  console.log("BEFORE", JSON.stringify(before));

  console.log("1) raw_records");
  const delRaw = await deleteBatched(
    "bm_raw_records",
    `source_id=eq.${SOURCE}`,
    BATCH,
  );

  console.log("2) documents");
  const delDocs = await deleteBatched(
    "bm_documents",
    `source=eq.${SOURCE}`,
    BATCH,
  );

  console.log("3) sync_runs");
  const delRuns = await deleteBatched(
    "bm_sync_runs",
    `source_id=eq.${SOURCE}`,
    200,
  );

  console.log("4) leftovers");
  const leftoverVer = await deleteBatched(
    "bm_document_versions",
    `source_id=eq.${SOURCE}`,
    200,
  );
  const leftoverProv = await deleteBatched(
    "bm_document_provenance",
    `source_id=eq.${SOURCE}`,
    200,
  );
  const leftoverAssets = await deleteBatched(
    "bm_raw_assets",
    `source_id=eq.${SOURCE}`,
    200,
  );
  const leftoverCp = await deleteBatched(
    "bm_sync_checkpoints",
    `source_id=eq.${SOURCE}`,
    200,
  );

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
      bm_raw_records: delRaw,
      bm_documents: delDocs,
      bm_sync_runs: delRuns,
      leftover_versions: leftoverVer,
      leftover_provenance: leftoverProv,
      leftover_assets: leftoverAssets,
      leftover_checkpoints: leftoverCp,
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
