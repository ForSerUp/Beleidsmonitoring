import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { expandFtsQuery } from "../src/lib/search/expand-fts-query";

for (const f of [".env", ".env.local"]) {
  const p = resolve(f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("missing env");
  process.exit(1);
}

const queries = [
  "circulaire economie",
  expandFtsQuery("circulaire economie"),
  "circulaire or circulair economie or economisch",
];

async function main() {
  for (const q of queries) {
    const res = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive_count`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        search_query: q,
        min_score: 0,
        filter_area: "NL",
      }),
    });
    const text = await res.text();
    console.log(JSON.stringify({ q, status: res.status, body: text }));
  }
}

main();
