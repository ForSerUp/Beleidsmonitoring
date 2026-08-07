/**
 * Baseline metrics for Polpo-recall roadmap (Fase 1 exit gate).
 *
 * Usage: npx tsx scripts/measure-archive-baseline.mts
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { bodyLooksSubstantive } from "../src/lib/archive/text-quality";
import { expandFtsQuery } from "../src/lib/search/expand-fts-query";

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
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  Prefer: "count=exact",
};

async function countTable(table: string, filter?: string): Promise<number | null> {
  const qs = filter ? `?${filter}&select=id&limit=1` : "?select=id&limit=1";
  const res = await fetch(`${url}/rest/v1/${table}${qs}`, { headers });
  if (!res.ok) return null;
  const range = res.headers.get("content-range");
  if (!range) return 0;
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

async function rpcCount(
  query: string,
  filters?: { dateFrom?: string; dateTo?: string },
): Promise<number | null> {
  const res = await fetch(`${url}/rest/v1/rpc/bm_search_documents_archive_count`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      search_query: query,
      min_score: 0,
      filter_area: "NL",
      filter_date_from: filters?.dateFrom
        ? `${filters.dateFrom}T00:00:00.000Z`
        : null,
      filter_date_to: filters?.dateTo
        ? `${filters.dateTo}T23:59:59.999Z`
        : null,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as number | string;
  return Number(data);
}

async function sampleSubstantiveRatio(): Promise<number | null> {
  const res = await fetch(
    `${url}/rest/v1/bm_documents?select=body_text,metadata&limit=2000`,
    { headers },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{
    body_text?: string;
    metadata?: Record<string, unknown>;
  }>;
  if (!rows.length) return 0;
  const substantive = rows.filter(
    (row) =>
      bodyLooksSubstantive(row.body_text) ||
      Boolean(row.metadata?.resourceProcessedAt || row.metadata?.textExtractedAt),
  ).length;
  return substantive / rows.length;
}

async function main() {
  const totalDocs = await countTable("bm_documents");
  const tkDocs = await countTable("bm_documents", "source=eq.tweede_kamer");
  const oepDocs = await countTable(
    "bm_documents",
    "source=eq.officiele_bekendmakingen",
  );
  const bwbDocs = await countTable("bm_documents", "source=eq.bwb");
  const ceExpanded = expandFtsQuery("circulaire economie");
  const oneYear = {
    dateFrom: "2025-08-05",
    dateTo: "2026-08-05",
  };
  const ceHits = await rpcCount(ceExpanded);
  const ceHitsRaw = await rpcCount("circulaire economie");
  const ceHitsOneYear = await rpcCount(ceExpanded, oneYear);
  const ceHitsRawOneYear = await rpcCount("circulaire economie", oneYear);
  const substantiveRatio = await sampleSubstantiveRatio();
  const outboxPending = await countTable(
    "bm_outbox_events",
    "status=eq.pending",
  );
  const outboxExtractPending = await countTable(
    "bm_outbox_events",
    "status=eq.pending&event_type=eq.extract_text",
  );
  const outboxDead = await countTable("bm_outbox_events", "status=eq.dead");
  const versions = await countTable("bm_document_versions");
  const identifiers = await countTable("bm_document_identifiers");

  const report = {
    measuredAt: new Date().toISOString(),
    archivePipelineEnabled: process.env.ARCHIVE_PIPELINE_ENABLED === "true" ||
      process.env.ARCHIVE_PIPELINE_ENABLED === "1" ||
      process.env.ARCHIVE_PIPELINE_ENABLED === "yes" ||
      process.env.ARCHIVE_PIPELINE_ENABLED === "on",
    archiveSearchDisabled:
      process.env.ARCHIVE_SEARCH_DISABLED === "true" ||
      process.env.ARCHIVE_SEARCH_DISABLED === "1",
    documents: {
      total: totalDocs,
      tweede_kamer: tkDocs,
      officiele_bekendmakingen: oepDocs,
      bwb: bwbDocs,
    },
    outbox: {
      pending: outboxPending,
      extractTextPending: outboxExtractPending,
      dead: outboxDead,
    },
    versions: {
      documentVersions: versions,
      identifiers,
    },
    search: {
      circulaireEconomieHits: ceHits,
      circulaireEconomieHitsRaw: ceHitsRaw,
      circulaireEconomieHitsOneYear: ceHitsOneYear,
      circulaireEconomieHitsRawOneYear: ceHitsRawOneYear,
      ftsQueryExpanded: ceExpanded,
    },
    textQuality: {
      substantiveSampleRatio: substantiveRatio,
    },
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
