/**
 * Runs the real outbox SQL (bm_outbox_events from 003, claim RPC from 006,
 * 009_outbox_integrity) in an in-process Postgres (PGlite) and checks the
 * queue contract the extract worker relies on.
 * Usage: npx tsx scripts/test-outbox-integrity.mts
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const migrations = resolve(process.cwd(), "supabase/migrations");

function block(file: string, start: RegExp, end: RegExp): string {
  const sql = readFileSync(resolve(migrations, file), "utf8");
  const from = sql.search(start);
  if (from < 0) throw new Error(`${file}: start niet gevonden (${start})`);
  const rest = sql.slice(from);
  const match = rest.match(end);
  if (!match || match.index === undefined) throw new Error(`${file}: einde niet gevonden`);
  return rest.slice(0, match.index + match[0].length);
}

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

const db = new PGlite();
await db.exec(block("003_archive_pipeline.sql", /create table if not exists public\.bm_outbox_events/, /\);\n/));
await db.exec(block("003_archive_pipeline.sql", /create index if not exists bm_outbox_events_poll_idx/, /;\n/));
await db.exec(block("006_outbox_claim_and_fts_body.sql", /create or replace function public\.bm_claim_outbox_batch/, /\$\$;\n/));

type Row = { id: string; event_type: string; status: string; dedupe_key?: string | null; last_error: string | null };
async function insert(eventType: string, payload: object, status: string, ageMinutes = 0): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.bm_outbox_events (event_type, payload, status, created_at, updated_at)
     values ($1, $2::jsonb, $3, now() - make_interval(mins => $4), now() - make_interval(mins => $4))
     returning id`,
    [eventType, JSON.stringify(payload), status, ageMinutes],
  );
  return r.rows[0].id;
}
async function row(id: string): Promise<Row> {
  return (await db.query<Row>("select * from public.bm_outbox_events where id = $1", [id])).rows[0];
}

// State as it exists in production before 009: duplicate extract events for
// one document, a stranded 'reconcile' row, and a finished event.
const docA = { sourceId: "officiele_bekendmakingen", externalId: "stcrt-2024-1", documentId: "ob-stcrt-2024-1" };
const oldestA = await insert("extract_text", docA, "pending", 30);
const dupA = await insert("extract_text", docA, "pending", 20);
const doneA = await insert("extract_text", docA, "done", 40);
const reconcile = await insert("reconcile", { action: "process_backfill_run", runId: "r1" }, "processing", 90);

const migration009 = resolve(migrations, "009_outbox_integrity.sql");
if (!existsSync(migration009)) {
  check("009_outbox_integrity.sql bestaat", false, migration009);
  process.exit(1);
}
await db.exec(readFileSync(migration009, "utf8"));
await db.exec(readFileSync(migration009, "utf8"));
check("009 is herhaalbaar", true);

check("oudste open event per document blijft open", (await row(oldestA)).status === "pending", await row(oldestA));
check("dubbel open event wordt 'dead' met reden", (await row(dupA)).status === "dead" && /duplicaat/.test((await row(dupA)).last_error ?? ""), await row(dupA));
check("afgerond event blijft 'done'", (await row(doneA)).status === "done", await row(doneA));
check("event zonder consumer wordt 'dead' met reden", (await row(reconcile)).status === "dead" && /geen consumer/.test((await row(reconcile)).last_error ?? ""), await row(reconcile));

async function enqueue(payload: typeof docA): Promise<string[]> {
  const events = [{ event_type: "extract_text", payload, dedupe_key: `extract_text:${payload.sourceId}:${payload.externalId}` }];
  const r = await db.query<{ bm_enqueue_outbox: string }>("select * from public.bm_enqueue_outbox($1::jsonb)", [JSON.stringify(events)]);
  return r.rows.map((x) => Object.values(x)[0] as string);
}
check("enqueue van een document met open event voegt niets toe", (await enqueue(docA)).length === 0);
const docB = { sourceId: "bwb", externalId: "BWBR0001", documentId: "bwb-BWBR0001" };
const firstB = await enqueue(docB);
check("enqueue van een nieuw document voegt één event toe", firstB.length === 1, firstB);
check("tweede enqueue van hetzelfde document is een no-op", (await enqueue(docB)).length === 0);

await insert("reconcile", { action: "x" }, "pending");
async function claim(limit: number, lease: number): Promise<Row[]> {
  return (await db.query<Row>("select * from public.bm_claim_outbox_batch($1, 'extract_text', $2)", [limit, lease])).rows;
}
const claimed = await claim(50, 1800);
check("claim neemt alleen extract_text", claimed.length > 0 && claimed.every((r) => r.event_type === "extract_text"), claimed.map((r) => r.event_type));
check("geclaimde events staan op 'processing'", claimed.every((r) => r.status === "processing"));
check("verse claim wordt niet opnieuw geclaimd binnen de lease", (await claim(50, 1800)).length === 0);

await db.query("update public.bm_outbox_events set updated_at = now() - interval '2 hours' where id = $1", [firstB[0]]);
const reclaimed = await claim(50, 1800);
check("verlopen claim (worker gestopt) wordt opnieuw geclaimd", reclaimed.length === 1 && reclaimed[0].id === firstB[0], reclaimed.map((r) => r.id));

await db.query("update public.bm_outbox_events set status = 'pending', attempts = attempts + 1 where id = $1 and status = 'processing'", [firstB[0]]);
check("terugzetten naar 'pending' na een mislukte poging botst niet met de dedupe-index", (await row(firstB[0])).status === "pending");

console.log(failures === 0 ? "\nALLE CHECKS GESLAAGD" : `\n${failures} CHECK(S) GEFAALD`);
process.exit(failures === 0 ? 0 : 1);
