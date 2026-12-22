/**
 * Checks two backfill guarantees without a database or network:
 * - a window with more records than KOOP SRU can page through (10,000) is
 *   refused before anything is kept, so the caller can split it;
 * - a normal batch hands its checkpoint to the caller (commitCheckpoint)
 *   instead of saving it while fetching.
 * Usage: npx tsx scripts/test-backfill-windows.mts
 */
process.env.ARCHIVE_PIPELINE_ENABLED = "true";
process.env.SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_ENABLED = "true";

const { runBackfillBatch } = await import("@/lib/archive/jobs/backfill");
type Fetcher = Parameters<typeof runBackfillBatch>[1];

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

function fetcher(upstreamTotal: number): Fetcher {
  return async ({ page }) => ({
    page: {
      records: [{ externalId: `stcrt-${page}`, payload: { id: page }, rawHash: `h${page}` }],
      nextCursor: String(page + 1),
      upstreamTotal,
      hasMore: page * 100 < upstreamTotal,
      watermark: null,
    },
    documents: [],
  });
}

const input = {
  sourceId: "officiele_bekendmakingen",
  mode: "backfill" as const,
  dateFrom: "2024-08-01",
  dateTo: "2024-08-31",
  pageBudget: 2,
};

const tooLarge = await runBackfillBatch(input, fetcher(43_313));
check("venster boven 10.000 records wordt geweigerd", tooLarge.ok === false && tooLarge.windowTooLarge?.upstreamTotal === 43_313, tooLarge);
check("geweigerd venster levert geen documenten en geen checkpoint op", tooLarge.documents.length === 0 && tooLarge.commitCheckpoint === undefined);

const atLimit = await runBackfillBatch({ ...input, dateFrom: "2024-08-17", dateTo: "2024-08-17" }, fetcher(10_000));
check("venster van precies 10.000 records mag", atLimit.ok === true && !atLimit.windowTooLarge, atLimit);

const normal = await runBackfillBatch({ ...input, dateFrom: "2024-08-14", dateTo: "2024-08-14" }, fetcher(148));
check("normale batch geeft het checkpoint aan de aanroeper", normal.ok === true && typeof normal.commitCheckpoint === "function", normal);

console.log(failures === 0 ? "\nALLE CHECKS GESLAAGD" : `\n${failures} CHECK(S) GEFAALD`);
process.exit(failures === 0 ? 0 : 1);
