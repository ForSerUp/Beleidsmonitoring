/**
 * Purge ALL officiele_bekendmakingen (OEP) data from Supabase.
 * OEP-only. Does not delete bm_sources registry row. No TK/BWB deletes.
 *
 * FK-safe order:
 *   outbox → identifiers/texts/relations → versions →
 *   raw/assets/provenance → documents → sync_runs → checkpoints
 *
 * Usage: npx tsx scripts/purge-oep-source.mts
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const SOURCE = "officiele_bekendmakingen";
const BATCH = 1000;
const OUTBOX_BATCH = 500;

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

async function fetchJson<T>(
  pathAndQuery: string,
  init: RequestInit = {},
  attempts = 8,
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
        `  retry ${a}/${attempts} status=${res.status} ${pathAndQuery.slice(0, 90)}`,
      );
      await sleep(2000 * a);
      continue;
    }
    break;
  }
  return { ok: false, status: lastStatus, data: null as T, text: lastText };
}

async function rpcSql<T = unknown>(
  query: string,
): Promise<{ ok: boolean; data: T; text: string; status: number }> {
  // Prefer PostgREST RPC if available; fall back unused — we use REST deletes.
  void query;
  return { ok: false, data: null as T, text: "", status: 0 };
}
void rpcSql;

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

async function selectIds(
  table: string,
  filter: string,
  batch = BATCH,
): Promise<string[]> {
  const q = `${table}?select=id&${filter}&limit=${batch}&order=id.asc`;
  const { ok, data, text, status } = await fetchJson<Array<{ id: string }>>(q);
  if (!ok) throw new Error(`select ${table} ${status}: ${text.slice(0, 300)}`);
  return (data ?? []).map((r) => r.id);
}

async function deleteByIds(table: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  // chunk further if URL would be huge
  const chunk = 200;
  let n = 0;
  for (let i = 0; i < ids.length; i += chunk) {
    const slice = ids.slice(i, i + chunk);
    const q = `${table}?id=in.(${slice.join(",")})`;
    const { ok, text, status } = await fetchJson(q, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    if (!ok) throw new Error(`delete ${table} ${status}: ${text.slice(0, 400)}`);
    n += slice.length;
  }
  return n;
}

async function deleteBatched(
  table: string,
  filter: string,
  batch = BATCH,
): Promise<number> {
  let total = 0;
  for (;;) {
    const ids = await selectIds(table, filter, batch);
    if (!ids.length) break;
    total += await deleteByIds(table, ids);
    if (total % 2000 === 0 || ids.length < batch) {
      console.log(`  ${table}: ${total}`);
    }
    await sleep(50);
  }
  console.log(`  ${table}: done ${total}`);
  return total;
}

/** Delete outbox rows for OEP via keyset scan + client filter. */
async function deleteOutboxOep(): Promise<{ deleted: number; scanned: number }> {
  let deleted = 0;
  let scanned = 0;
  let after: string | null = null;
  for (;;) {
    const cursor = after ? `&id=gt.${after}` : "";
    const q = `bm_outbox_events?select=id,payload&order=id.asc&limit=${OUTBOX_BATCH}${cursor}`;
    const { ok, data, text, status } = await fetchJson<
      Array<{ id: string; payload: Record<string, unknown> | null }>
    >(q);
    if (!ok) throw new Error(`outbox scan ${status}: ${text.slice(0, 300)}`);
    const rows = data ?? [];
    if (!rows.length) break;
    scanned += rows.length;
    after = rows[rows.length - 1]!.id;
    const oepIds = rows
      .filter((r) => r.payload && r.payload.sourceId === SOURCE)
      .map((r) => r.id);
    if (oepIds.length) {
      deleted += await deleteByIds("bm_outbox_events", oepIds);
    }
    if (scanned % 5000 === 0) {
      console.log(`  outbox scanned=${scanned} deleted=${deleted}`);
    }
    if (rows.length < OUTBOX_BATCH) break;
    await sleep(20);
  }
  console.log(`  outbox: scanned=${scanned} deleted=${deleted}`);
  return { deleted, scanned };
}

async function deleteVersionChildren(): Promise<{
  identifiers: number;
  texts: number;
  relations: number;
  versions: number;
}> {
  // Child rows (identifiers/texts/relations/provenance) CASCADE on version delete.
  // Deleting versions in small REST batches avoids statement_timeout without
  // per-child round-trips.
  const versions = await deleteBatched(
    "bm_document_versions",
    `source_id=eq.${SOURCE}`,
    200,
  );
  return { identifiers: 0, texts: 0, relations: 0, versions };
}

async function probeResidual(table: string, filter: string): Promise<number> {
  try {
    const ids = await selectIds(table, filter, 1);
    return ids.length;
  } catch {
    return -1;
  }
}

async function main() {
  console.log(`=== PURGE OEP source=${SOURCE} ===`);
  console.log(`started=${new Date().toISOString()} batch=${BATCH}`);

  const before = {
    bm_sync_checkpoints: await countExact(
      `bm_sync_checkpoints?source_id=eq.${SOURCE}`,
    ),
    bm_sync_runs: await countExact(`bm_sync_runs?source_id=eq.${SOURCE}`),
    bm_document_provenance: await countExact(
      `bm_document_provenance?source_id=eq.${SOURCE}`,
    ),
    bm_document_versions: await countExact(
      `bm_document_versions?source_id=eq.${SOURCE}`,
    ),
    bm_raw_assets: await countExact(`bm_raw_assets?source_id=eq.${SOURCE}`),
    bm_raw_records: await countExact(`bm_raw_records?source_id=eq.${SOURCE}`),
    bm_documents: await countExact(`bm_documents?source=eq.${SOURCE}`),
  };
  console.log("BEFORE", JSON.stringify(before));

  console.log("1) outbox");
  const outbox = await deleteOutboxOep();

  console.log("2) version children + versions");
  const child = await deleteVersionChildren();

  console.log("3) provenance");
  const delProv = await deleteBatched(
    "bm_document_provenance",
    `source_id=eq.${SOURCE}`,
  );

  console.log("4) raw_assets");
  const delAssets = await deleteBatched(
    "bm_raw_assets",
    `source_id=eq.${SOURCE}`,
  );

  console.log("5) raw_records");
  const delRaw = await deleteBatched(
    "bm_raw_records",
    `source_id=eq.${SOURCE}`,
  );

  console.log("6) bm_documents");
  const delDocs = await deleteBatched("bm_documents", `source=eq.${SOURCE}`);

  console.log("7) sync_runs");
  const delRuns = await deleteBatched(
    "bm_sync_runs",
    `source_id=eq.${SOURCE}`,
  );

  console.log("8) checkpoints");
  const delCheckpoints = await deleteBatched(
    "bm_sync_checkpoints",
    `source_id=eq.${SOURCE}`,
  );

  // leftover sweep
  console.log("9) leftover versions");
  const leftoverVer = await deleteBatched(
    "bm_document_versions",
    `source_id=eq.${SOURCE}`,
  );

  console.log("10) outbox second pass");
  const outbox2 = await deleteOutboxOep();

  const after = {
    bm_sync_checkpoints: await countExact(
      `bm_sync_checkpoints?source_id=eq.${SOURCE}`,
    ),
    bm_sync_runs: await countExact(`bm_sync_runs?source_id=eq.${SOURCE}`),
    bm_document_provenance: await countExact(
      `bm_document_provenance?source_id=eq.${SOURCE}`,
    ),
    bm_document_versions: await countExact(
      `bm_document_versions?source_id=eq.${SOURCE}`,
    ),
    bm_raw_assets: await countExact(`bm_raw_assets?source_id=eq.${SOURCE}`),
    bm_raw_records: await countExact(`bm_raw_records?source_id=eq.${SOURCE}`),
    bm_documents: await countExact(`bm_documents?source=eq.${SOURCE}`),
  };

  const residual = {
    docs: await probeResidual("bm_documents", `source=eq.${SOURCE}`),
    raw: await probeResidual("bm_raw_records", `source_id=eq.${SOURCE}`),
    versions: await probeResidual(
      "bm_document_versions",
      `source_id=eq.${SOURCE}`,
    ),
    checkpoints: await probeResidual(
      "bm_sync_checkpoints",
      `source_id=eq.${SOURCE}`,
    ),
    sync_runs: await probeResidual("bm_sync_runs", `source_id=eq.${SOURCE}`),
    provenance: await probeResidual(
      "bm_document_provenance",
      `source_id=eq.${SOURCE}`,
    ),
  };

  const tkDocs = await countExact(`bm_documents?source=eq.tweede_kamer`);
  const bwbDocs = await countExact(`bm_documents?source=eq.bwb`);

  const report = {
    source: SOURCE,
    finished: new Date().toISOString(),
    before,
    deleted: {
      bm_outbox_events: outbox.deleted + outbox2.deleted,
      bm_outbox_scanned: outbox.scanned + outbox2.scanned,
      bm_document_identifiers: child.identifiers,
      bm_document_texts: child.texts,
      bm_document_relations: child.relations,
      bm_document_versions: child.versions + leftoverVer,
      bm_document_provenance: delProv,
      bm_raw_assets: delAssets,
      bm_raw_records: delRaw,
      bm_documents: delDocs,
      bm_sync_runs: delRuns,
      bm_sync_checkpoints: delCheckpoints,
    },
    after,
    residual_probe: residual,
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

  const residualLeft = Object.values(residual).reduce(
    (a, b) => a + (b > 0 ? b : 0),
    0,
  );
  const afterLeft = Object.values(after).reduce(
    (a, b) => a + (b > 0 ? b : 0),
    0,
  );
  if (residualLeft > 0 || afterLeft > 0) {
    console.error("WARN residual OEP rows remain");
    process.exit(2);
  }
  console.log("OK: OEP purged");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
