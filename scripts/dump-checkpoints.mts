/**
 * Dump TK/OEP/BWB sync checkpoints (read-only).
 * Usage: npx tsx scripts/dump-checkpoints.mts
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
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
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase env");
  process.exit(1);
}

async function main() {
  const headers = {
    apikey: key!,
    Authorization: `Bearer ${key}`,
  };
  const res = await fetch(
    `${url}/rest/v1/bm_sync_checkpoints?select=source_id,stream_key,cursor_value,updated_at&source_id=in.(tweede_kamer,officiele_bekendmakingen,bwb)&order=source_id.asc,stream_key.asc&limit=200`,
    { headers },
  );
  const rows = await res.json();
  const out = {
    ok: res.ok,
    status: res.status,
    count: Array.isArray(rows) ? rows.length : 0,
    checkpoints: rows,
  };
  writeFileSync(
    resolve(process.cwd(), "polpo-checkpoints-pre.json"),
    JSON.stringify(out, null, 2),
    "utf8",
  );
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
