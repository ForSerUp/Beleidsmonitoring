/**
 * Probe whether bm_search_documents_archive still hits PGRST203.
 * Usage: npx tsx scripts/probe-fts-overload.mts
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
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase URL or service role key");
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

async function main() {
  const search = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      search_query: "klimaat",
      min_score: 0,
      result_limit: 1,
      result_offset: 0,
    }),
  });
  const searchBody = await search.text();
  const count = await fetch(
    `${url}/rest/v1/rpc/bm_search_documents_archive_count`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ search_query: "klimaat", min_score: 0 }),
    },
  );
  const countBody = await count.text();
  const pgrst203 =
    searchBody.includes("PGRST203") || countBody.includes("PGRST203");
  console.log(
    JSON.stringify(
      {
        searchStatus: search.status,
        countStatus: count.status,
        pgrst203,
        searchSnippet: searchBody.slice(0, 240),
        countSnippet: countBody.slice(0, 120),
        migration007Needed: pgrst203,
      },
      null,
      2,
    ),
  );
  process.exit(pgrst203 ? 2 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
