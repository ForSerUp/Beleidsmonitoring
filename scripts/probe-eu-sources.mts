/**
 * Lightweight read-only EU source probe (no DB writes).
 * One source at a time, page=1, short window — safe alongside NL backfill.
 *
 * Run: npx tsx scripts/probe-eu-sources.mts [sourceId|priority]
 */
import { filterEuDocuments, getIngestionRejectReason } from "../src/lib/eu/ingestion.ts";
import { haveYourSayAdapter } from "../src/lib/sources/eu/have-your-say.ts";
import {
  cellarAdapter,
  eurLexAdapter,
  officialJournalAdapter,
} from "../src/lib/sources/eu/cellar-adapters.ts";
import { epOpenDataAdapter } from "../src/lib/sources/eu/ep-open-data.ts";
import { epLegislativeObservatoryAdapter } from "../src/lib/sources/eu/ep-legislative-observatory.ts";
import { councilRegisterAdapter } from "../src/lib/sources/eu/council-register.ts";
import { delegatedActsRegisterAdapter } from "../src/lib/sources/eu/delegated-acts-register.ts";
import { comitologyRegisterAdapter } from "../src/lib/sources/eu/comitology-register.ts";
import { commissionWorkProgrammeAdapter } from "../src/lib/sources/eu/commission-work-programme.ts";
import type { DocumentSourceAdapter } from "../src/lib/sources/types.ts";

const ALL: DocumentSourceAdapter[] = [
  haveYourSayAdapter,
  eurLexAdapter,
  cellarAdapter,
  epOpenDataAdapter,
  epLegislativeObservatoryAdapter,
  delegatedActsRegisterAdapter,
  commissionWorkProgrammeAdapter,
  councilRegisterAdapter,
  comitologyRegisterAdapter,
  officialJournalAdapter,
];

const PRIORITY = new Set([
  "have_your_say",
  "eur_lex",
  "cellar",
  "ep_open_data",
  "ep_legislative_observatory",
]);

const arg = process.argv[2] ?? "priority";
const adapters =
  arg === "all"
    ? ALL
    : arg === "priority"
      ? ALL.filter((a) => PRIORITY.has(a.id))
      : ALL.filter((a) => a.id === arg);

if (adapters.length === 0) {
  console.error(`Unknown source: ${arg}`);
  process.exit(1);
}

const since = new Date();
since.setUTCDate(since.getUTCDate() - 90);
const dateFrom = since.toISOString().slice(0, 10);

for (const adapter of adapters) {
  const started = Date.now();
  process.stdout.write(`\n=== ${adapter.id} (page=1, dateFrom=${dateFrom}) ===\n`);
  try {
    const docs = await adapter.fetchDocuments({ page: 1, dateFrom, maxPages: 1 });
    const { accepted, rejected } = filterEuDocuments(docs);
    const reasons = new Map<string, number>();
    for (const item of rejected) {
      const code = item.reason.code;
      reasons.set(code, (reasons.get(code) ?? 0) + 1);
    }
    const sampleReject = rejected.slice(0, 3).map((item) => ({
      title: (item.document.titleNl || item.document.titleEn || item.document.title || "").slice(
        0,
        80,
      ),
      code: item.reason.code,
      celex: item.document.celexNumber ?? null,
      proc: item.document.procedureId ?? null,
    }));
    const sampleAccept = accepted.slice(0, 2).map((doc) => ({
      title: (doc.titleNl || doc.titleEn || doc.title || "").slice(0, 80),
      celex: doc.celexNumber ?? null,
      proc: doc.procedureId ?? null,
      com: doc.comNumber ?? null,
    }));
    console.log(
      JSON.stringify(
        {
          ms: Date.now() - started,
          fetched: docs.length,
          accepted: accepted.length,
          rejected: rejected.length,
          rejectReasons: Object.fromEntries(reasons),
          status: adapter.getStatus(),
          sampleAccept,
          sampleReject,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.log(
      JSON.stringify(
        {
          ms: Date.now() - started,
          error: error instanceof Error ? error.message : String(error),
          status: adapter.getStatus(),
        },
        null,
        2,
      ),
    );
  }
}
