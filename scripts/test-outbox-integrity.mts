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
const olderA = await insert("extract_text", docA, "pending", 30);
const newerA = await insert("extract_text", docA, "pending", 20);
const doneA = await insert("extract_text", docA, "done", 40);
const reconcile = await insert("reconcile", { action: "process_backfill_run", runId: "r1" }, "processing", 90);

const migration009 = resolve(migrations, "009_outbox_integrity.sql");
if (!existsSync(migration009)) {
  check("009_outbox_integrity.sql bestaat", false, migration009);
  process.exit(1);
}
const sql009 = readFileSync(migration009, "utf8");
await db.exec(sql009);

check("nieuwste pending event per document blijft open", (await row(newerA)).status === "pending", await row(newerA));
check("ouder dubbel pending event wordt 'dead' met reden", (await row(olderA)).status === "dead" && /duplicaat/.test((await row(olderA)).last_error ?? ""), await row(olderA));
check("afgerond event blijft 'done'", (await row(doneA)).status === "done", await row(doneA));
check("event zonder consumer wordt 'dead' met reden", (await row(reconcile)).status === "dead" && /geen consumer/.test((await row(reconcile)).last_error ?? ""), await row(reconcile));

// Old code still deployed after 009 inserts rows without dedupe_key,
// duplicates included; re-running 009 must still succeed.
await insert("extract_text", docA, "pending", 5);
await insert("extract_text", { ...docA, externalId: "stcrt-2024-9" }, "pending", 4);
await insert("extract_text", { ...docA, externalId: "stcrt-2024-9" }, "pending", 3);
let rerunOk = true;
try {
  await db.exec(sql009);
} catch (e) {
  rerunOk = false;
  console.log(String(e));
}
check("009 opnieuw draaien na rijen van oude code slaagt", rerunOk);
const pendingPerKey = await db.query<{ dedupe_key: string; n: number }>(
  "select dedupe_key, count(*)::int as n from public.bm_outbox_events where status = 'pending' group by dedupe_key having count(*) > 1",
);
check("na opnieuw draaien hooguit één pending event per document", pendingPerKey.rows.length === 0, pendingPerKey.rows);
await db.query("update public.bm_outbox_events set status = 'done' where status = 'pending'");

const keyOf = (p: { sourceId: string; externalId: string }) => `extract_text:${p.sourceId}:${p.externalId}`;
async function enqueue(payload: typeof docA): Promise<string[]> {
  const events = [{ event_type: "extract_text", payload, dedupe_key: keyOf(payload) }];
  const r = await db.query<Record<string, string>>("select * from public.bm_enqueue_outbox($1::jsonb)", [JSON.stringify(events)]);
  return r.rows.map((x) => Object.values(x)[0]);
}
const MAX = 3;
const LEASE = 1800;
async function claim(limit = 50): Promise<Row[]> {
  return (await db.query<Row>("select * from public.bm_claim_outbox_batch($1, 'extract_text', $2, $3)", [limit, LEASE, MAX])).rows;
}
async function start(id: string): Promise<number | null> {
  const r = await db.query<Record<string, number | null>>("select public.bm_start_outbox_attempt($1) as a", [id]);
  return r.rows[0].a;
}
async function complete(id: string, ok: boolean, msg: string | null = null) {
  await db.query("select public.bm_complete_outbox($1, $2, $3, $4)", [id, ok, msg, MAX]);
}
async function expireLease(id: string) {
  await db.query("update public.bm_outbox_events set updated_at = now() - interval '2 hours' where id = $1", [id]);
}
async function makeAvailable(id: string) {
  await db.query("update public.bm_outbox_events set available_at = now() - interval '1 minute' where id = $1", [id]);
}

const docB = { sourceId: "bwb", externalId: "BWBR0001", documentId: "bwb-BWBR0001" };
const [b1] = await enqueue(docB);
check("enqueue van een nieuw document voegt één event toe", Boolean(b1));
check("tweede enqueue terwijl het event pending is: no-op", (await enqueue(docB)).length === 0);

await insert("reconcile", { action: "x" }, "pending");
const claimed = await claim();
check("claim neemt alleen extract_text", claimed.length === 1 && claimed[0].id === b1, claimed.map((r) => r.event_type));
check("verse claim wordt niet opnieuw geclaimd binnen de lease", (await claim()).length === 0);

check("start telt een poging", (await start(b1)) === 1);
const [b2] = await enqueue(docB);
check("enqueue terwijl het event processing is (document opnieuw opgehaald): nieuw pending event", Boolean(b2));
await complete(b1, false, "extractie mislukt");
check("mislukking terwijl een nieuwer event pending is: oude rij 'dead' (vervangen)", (await row(b1)).status === "dead" && /vervangen/.test((await row(b1)).last_error ?? ""), await row(b1));
await db.query("update public.bm_outbox_events set status = 'done' where id = $1", [b2]);

// A document that kills its worker every time ends dead after MAX attempts.
const docP = { sourceId: "officiele_bekendmakingen", externalId: "stcrt-2024-poison", documentId: "ob-poison" };
const [p] = await enqueue(docP);
let rounds = 0;
while ((await row(p)).status !== "dead" && rounds < MAX + 2) {
  const c = await claim();
  if (c.some((r) => r.id === p)) await start(p);
  await expireLease(p);
  rounds += 1;
}
await claim();
const poison = await row(p);
check(`document dat de worker steeds stopt eindigt 'dead' na ${MAX} pogingen`, poison.status === "dead" && /laatste poging/.test(poison.last_error ?? ""), { ...poison, rounds });

// Normal failure then success; attempts counted once per start.
const docC = { sourceId: "bwb", externalId: "BWBR0002", documentId: "bwb-BWBR0002" };
const [c1] = await enqueue(docC);
await claim();
await start(c1);
await complete(c1, false, "timeout");
const afterFail = await db.query<{ status: string; attempts: number }>("select status, attempts from public.bm_outbox_events where id = $1", [c1]);
check("mislukte poging: terug naar pending, attempts 1 (niet dubbel geteld)", afterFail.rows[0].status === "pending" && afterFail.rows[0].attempts === 1, afterFail.rows[0]);
await makeAvailable(c1);
await claim();
await start(c1);
await complete(c1, true);
check("geslaagde poging: done", (await row(c1)).status === "done");
await complete(c1, false, "te laat");
check("late mislukking van een oude eigenaar verandert 'done' niet", (await row(c1)).status === "done");

// Released rows go back to pending without using an attempt.
const docD = { sourceId: "bwb", externalId: "BWBR0003", documentId: "bwb-BWBR0003" };
const [d1] = await enqueue(docD);
await claim();
await db.query("select public.bm_release_outbox($1::uuid[])", [[d1]]);
const released = await db.query<{ status: string; attempts: number }>("select status, attempts from public.bm_outbox_events where id = $1", [d1]);
check("niet gestart event teruggegeven: pending, attempts 0", released.rows[0].status === "pending" && released.rows[0].attempts === 0, released.rows[0]);

// Fresh rows are claimed before rows that already used attempts, so a row
// that keeps killing its worker does not head every batch.
await db.query("update public.bm_outbox_events set status = 'done' where status in ('pending', 'processing')");
const docOld = { sourceId: "bwb", externalId: "BWBR0010", documentId: "bwb-BWBR0010" };
const docFresh = { sourceId: "bwb", externalId: "BWBR0011", documentId: "bwb-BWBR0011" };
const [oldRow] = await enqueue(docOld);
await db.query("update public.bm_outbox_events set attempts = 2, created_at = now() - interval '1 day' where id = $1", [oldRow]);
const [freshRow] = await enqueue(docFresh);
const first = await claim(1);
check("claim kiest eerst een verse rij boven een eerder geprobeerde", first.length === 1 && first[0].id === freshRow, first.map((r) => r.id));

console.log(failures === 0 ? "\nALLE CHECKS GESLAAGD" : `\n${failures} CHECK(S) GEFAALD`);
process.exit(failures === 0 ? 0 : 1);
