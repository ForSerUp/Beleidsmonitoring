/**
 * Bounded EU depth sync — one source at a time (safe alongside NL OEP backfill).
 * Uses the same syncEuSource path as admin/API; optional local page checkpoint
 * for resume (NOT NL archive checkpoints — do not touch those).
 *
 * Examples:
 *   npx tsx scripts/run-eu-depth-sync.mts --source=have_your_say --dry-run
 *   npx tsx scripts/run-eu-depth-sync.mts --priority --historical
 *   npx tsx scripts/run-eu-depth-sync.mts --source=eur_lex --maxPages=10 --page=11
 *   npx tsx scripts/run-eu-depth-sync.mts --source=ep_open_data --historical --resume
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  describeEuSyncDepthLimits,
  EU_PRIORITY_DEPTH_SOURCES,
  resolveEuFetchPages,
  resolveEuStartPage,
  type EuSyncWindowOptions,
} from "../src/lib/eu/history-config.ts";
import {
  LIVE_EU_ADAPTERS,
  syncEuSource,
} from "../src/lib/sources/eu-adapters.ts";
import type { DocumentSource } from "../src/lib/types/index.ts";

const CHECKPOINT_PATH = resolve(
  process.cwd(),
  "tmp",
  "eu-depth-checkpoints.json",
);

interface DepthCheckpoint {
  updatedAt: string;
  sources: Record<
    string,
    {
      nextPage: number;
      lastFetched: number;
      lastImported: number;
      historical?: boolean;
    }
  >;
}

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  return undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function loadCheckpoint(): DepthCheckpoint {
  if (!existsSync(CHECKPOINT_PATH)) {
    return { updatedAt: new Date().toISOString(), sources: {} };
  }
  try {
    return JSON.parse(readFileSync(CHECKPOINT_PATH, "utf8")) as DepthCheckpoint;
  } catch {
    return { updatedAt: new Date().toISOString(), sources: {} };
  }
}

function saveCheckpoint(state: DepthCheckpoint): void {
  mkdirSync(dirname(CHECKPOINT_PATH), { recursive: true });
  state.updatedAt = new Date().toISOString();
  writeFileSync(CHECKPOINT_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

const dryRun = hasFlag("dry-run");
const historical = hasFlag("historical");
const resume = hasFlag("resume");
const priorityOnly = hasFlag("priority");
const sourceArg = arg("source");
const maxPagesArg = arg("maxPages");
const pageArg = arg("page");

const liveIds = new Set(LIVE_EU_ADAPTERS.map((a) => a.id));

let sourceIds: DocumentSource[];
if (priorityOnly) {
  sourceIds = EU_PRIORITY_DEPTH_SOURCES.filter((id) =>
    liveIds.has(id),
  ) as DocumentSource[];
} else if (sourceArg) {
  if (!liveIds.has(sourceArg as DocumentSource)) {
    console.error(`Unknown or non-live EU source: ${sourceArg}`);
    console.error(`Live: ${[...liveIds].join(", ")}`);
    process.exit(1);
  }
  sourceIds = [sourceArg as DocumentSource];
} else {
  console.error(
    "Specify --source=<id> or --priority (have_your_say, eur_lex, cellar, ep_*).",
  );
  process.exit(1);
}

const limits = describeEuSyncDepthLimits();
console.log("EU depth limits:", JSON.stringify(limits, null, 2));
console.log(
  `Mode: ${historical ? "historical" : "interactive"} · dryRun=${dryRun} · resume=${resume}`,
);
console.log(`Sources (sequential): ${sourceIds.join(", ")}\n`);

const checkpoint = loadCheckpoint();

for (const sourceId of sourceIds) {
  const options: EuSyncWindowOptions = {
    sourceId,
    historical: historical || undefined,
  };
  if (maxPagesArg) options.maxPages = Number(maxPagesArg);
  if (pageArg) {
    options.page = Number(pageArg);
  } else if (resume && checkpoint.sources[sourceId]?.nextPage) {
    options.page = checkpoint.sources[sourceId].nextPage;
  }

  const budget = resolveEuFetchPages(options);
  const startPage = resolveEuStartPage(options);
  console.log(
    `=== ${sourceId} · startPage=${startPage} · maxPages=${budget} ===`,
  );

  if (dryRun) {
    console.log("  (dry-run — no fetch)\n");
    continue;
  }

  const started = Date.now();
  try {
    const result = await syncEuSource(sourceId, options);
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
      `  fetched/accepted via sync: imported=${result.imported}` +
        (result.ingestion
          ? ` fetched=${result.ingestion.fetched} accepted=${result.ingestion.accepted} rejected=${result.ingestion.rejected}`
          : "") +
        ` (${elapsed}s)`,
    );

    // Advance checkpoint by budget pages (empty-page early exit still bumps;
    // next run with --resume continues from here for deeper windows).
    checkpoint.sources[sourceId] = {
      nextPage: startPage + budget,
      lastFetched: result.ingestion?.fetched ?? result.imported,
      lastImported: result.imported,
      historical,
    };
    saveCheckpoint(checkpoint);
    console.log(
      `  checkpoint → nextPage=${startPage + budget} (${CHECKPOINT_PATH})\n`,
    );
  } catch (error) {
    console.error(
      `  ERROR: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
}

console.log("Done. Tip: re-run with --resume to continue from checkpoint.");
console.log(
  "Admin/API equivalent: POST /api/sources/sync { sourceId, historical, maxPages, page }",
);
