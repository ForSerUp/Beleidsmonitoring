/**
 * Read-only probe for EP Open Data parliamentary questions.
 * Run: npx tsx scripts/probe-ep-parliamentary-questions.mts [year] [limit]
 */
import {
  enrichEpOpenDataRow,
  epTitlesFromRow,
  extractComNumberFromEpRow,
  extractEpAttachmentUrls,
  extractProcedureIdFromEpRow,
  fetchEpOpenData,
  mapEpWorkTypeToDocumentType,
} from "../src/lib/sources/eu/ep-open-data-client.ts";
import { epOpenDataAdapter } from "../src/lib/sources/eu/ep-open-data.ts";
import { filterEuDocuments } from "../src/lib/eu/ingestion.ts";

const year = Number(process.argv[2] ?? new Date().getUTCFullYear());
const limit = Number(process.argv[3] ?? 2);

async function probe(
  label: string,
  path: string,
  params: Record<string, string | number | undefined>,
  feedKey: string,
) {
  process.stdout.write(`\n=== ${label} ===\n`);
  const started = Date.now();
  try {
    const rows = await fetchEpOpenData(path, params);
    const enriched = await Promise.all(
      rows.slice(0, limit).map((row) => enrichEpOpenDataRow(row, { forceDetail: true })),
    );
    const docs = enriched.map((row) =>
      epOpenDataAdapter.normalizeDocument({ row, feedKey }),
    );
    const { accepted, rejected } = filterEuDocuments(docs);
    console.log(
      JSON.stringify(
        {
          ms: Date.now() - started,
          path,
          params,
          listCount: rows.length,
          accepted: accepted.length,
          rejected: rejected.length,
          sampleAccept: accepted.map((doc) => ({
            externalId: doc.externalId,
            documentType: doc.documentType,
            title: (doc.titleNl || doc.titleEn || doc.title).slice(0, 100),
            epDocumentNumber: doc.epDocumentNumber ?? null,
            procedureId: doc.procedureId ?? null,
            comNumber: doc.comNumber ?? null,
            publishedAt: doc.publishedAt.slice(0, 10),
            hasPdf: Boolean(doc.metadata?.pdfUrl),
            sourceUrl: doc.sourceUrl,
          })),
          rawSample: enriched.slice(0, 1).map((row) => {
            const titles = epTitlesFromRow(row);
            return {
              identifier: row.identifier ?? null,
              work_type: row.work_type ?? null,
              mappedType: mapEpWorkTypeToDocumentType(row.work_type),
              procedureId: extractProcedureIdFromEpRow(row),
              comNumber: extractComNumberFromEpRow(row),
              title: titles.title.slice(0, 120),
              attachments: extractEpAttachmentUrls(row),
            };
          }),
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
          path,
          params,
          error: error instanceof Error ? error.message : String(error),
        },
        null,
        2,
      ),
    );
  }
}

await probe(
  "written",
  "parliamentary-questions",
  { year, limit, offset: 0, "work-type": "QUESTION_WRITTEN" },
  "parliamentary-questions-written",
);
await new Promise((r) => setTimeout(r, 1200));
await probe(
  "oral",
  "parliamentary-questions",
  { year, limit, offset: 0, "work-type": "QUESTION_ORAL" },
  "parliamentary-questions-oral",
);
