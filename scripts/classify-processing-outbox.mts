/**
 * Read-only classify bm_outbox_events status=processing.
 * Usage: npx tsx scripts/classify-processing-outbox.mts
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

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  Prefer: "count=exact",
};

async function count(filter: string): Promise<number | null> {
  const res = await fetch(
    `${url}/rest/v1/bm_outbox_events?${filter}&select=id&limit=1`,
    { headers },
  );
  const range = res.headers.get("content-range");
  const m = range?.match(/\/(\d+)$/);
  return m ? Number(m[1]) : null;
}

async function main() {
  const processing = await count("status=eq.processing");
  const pending = await count("status=eq.pending");
  const dead = await count("status=eq.dead");
  const done = await count("status=eq.done");

  const res = await fetch(
    `${url}/rest/v1/bm_outbox_events?status=eq.processing&select=id,event_type,attempts,last_error,available_at,created_at,updated_at,payload&order=updated_at.asc&limit=100`,
    {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    },
  );
  const rows = (await res.json()) as Array<Record<string, unknown>>;
  const now = Date.now();
  const classified = (Array.isArray(rows) ? rows : []).map((r) => {
    const updated = new Date(String(r.updated_at)).getTime();
    const ageMin = Math.round((now - updated) / 60_000);
    let klass: "active" | "mogelijk_stuck" | "definitief_stuck" = "active";
    if (ageMin > 60) klass = "definitief_stuck";
    else if (ageMin > 15) klass = "mogelijk_stuck";
    const payload = (r.payload ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      event_type: r.event_type,
      attempts: r.attempts,
      ageMin,
      class: klass,
      last_error: r.last_error ?? null,
      updated_at: r.updated_at,
      docId: payload.documentId ?? payload.document_id ?? null,
    };
  });

  const byClass = classified.reduce<Record<string, number>>((a, c) => {
    a[c.class] = (a[c.class] || 0) + 1;
    return a;
  }, {});

  const summary = {
    measuredAt: new Date().toISOString(),
    counts: { processing, pending, dead, done },
    byClass,
    reclaimSuggested: false,
    note:
      "Read-only. No broad reclaim. Only propose small SQL if definitief_stuck blocks workers.",
    rows: classified,
  };

  writeFileSync(
    resolve(process.cwd(), "polpo-processing-classify.json"),
    JSON.stringify(summary, null, 2),
    "utf8",
  );
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
