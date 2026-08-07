/**
 * Offline tests for EP parliamentary questions normalization (no network).
 * Run: npx tsx scripts/test-ep-parliamentary-questions.mts
 */
import assert from "node:assert/strict";
import {
  epTitlesFromRow,
  isEpParliamentaryQuestionWorkType,
  isEpReferenceTitle,
  mapEpWorkTypeToDocumentType,
  pickExactLanguageText,
  type EpOpenDataRow,
} from "../src/lib/sources/eu/ep-open-data-client.ts";
import { epOpenDataAdapter } from "../src/lib/sources/eu/ep-open-data.ts";
import {
  filterEuDocuments,
  getIngestionRejectReason,
} from "../src/lib/eu/ingestion.ts";
import { EU_DOCUMENT_TYPE_LABELS } from "../src/lib/eu/constants.ts";

function writtenRow(): EpOpenDataRow {
  return {
    id: "eli/dl/doc/E-10-2025-000001",
    type: "Work",
    identifier: "E-10-2025-000001",
    work_type: "def/ep-document-types/QUESTION_WRITTEN",
    document_date: "2025-01-01",
    epNumber: "E-000001/2025",
    title_dcterms: {
      pl: "Środki z KPO dla Polski",
      en: "NRRP funds for Poland",
    },
    is_realized_by: [
      {
        language: "http://publications.europa.eu/resource/authority/language/ENG",
        title: { en: "NRRP funds for Poland" },
        title_alternative: {
          en: "Question for written answer E-000001/2025 - to the Commission - Rule 144",
        },
        is_embodied_by: [
          {
            is_exemplified_by:
              "distribution/reds_iMaQp/E-10-2025-000001/E-10-2025-000001_en.pdf",
            media_type: "https://www.iana.org/assignments/media-types/application/pdf",
          },
        ],
      },
    ],
  };
}

function oralRow(): EpOpenDataRow {
  return {
    id: "eli/dl/doc/O-10-2025-000001",
    identifier: "O-10-2025-000001",
    work_type: "def/ep-document-types/QUESTION_ORAL",
    document_date: "2025-02-10",
    epNumber: "O-000001/2025",
    title_dcterms: {
      nl: "Beperkingsmaatregelen bij de uitvoer van AI-chips in de VS",
      en: "US AI chip export restrictions",
    },
    is_realized_by: [
      {
        language: "http://publications.europa.eu/resource/authority/language/NLD",
        title: {
          nl: "Beperkingsmaatregelen bij de uitvoer van AI-chips in de VS",
        },
      },
    ],
  };
}

assert.equal(
  mapEpWorkTypeToDocumentType("def/ep-document-types/QUESTION_WRITTEN"),
  "written_question",
);
assert.equal(
  mapEpWorkTypeToDocumentType("def/ep-document-types/QUESTION_ORAL"),
  "oral_question",
);
assert.equal(isEpParliamentaryQuestionWorkType("QUESTION_WRITTEN"), true);
assert.equal(isEpReferenceTitle("E-10-2025-000001"), true);
assert.equal(isEpReferenceTitle("O-10-2025-000002"), true);
assert.equal(isEpReferenceTitle("NRRP funds for Poland"), false);

assert.equal(
  pickExactLanguageText({ pl: "x", en: "NRRP funds for Poland" }, ["nl", "NL"]),
  null,
);
assert.equal(
  pickExactLanguageText({ pl: "x", en: "NRRP funds for Poland" }, ["en", "EN"]),
  "NRRP funds for Poland",
);

const writtenTitles = epTitlesFromRow(writtenRow());
assert.equal(writtenTitles.titleEn, "NRRP funds for Poland");
assert.equal(writtenTitles.titleNl, null, "PL must not be labeled as NL");
assert.equal(writtenTitles.title, "NRRP funds for Poland");

const oralTitles = epTitlesFromRow(oralRow());
assert.match(oralTitles.titleNl ?? "", /AI-chips/);
assert.equal(oralTitles.titleEn, "US AI chip export restrictions");

const writtenDoc = epOpenDataAdapter.normalizeDocument({
  row: writtenRow(),
  feedKey: "parliamentary-questions-written",
});
assert.equal(writtenDoc.documentType, "written_question");
assert.equal(writtenDoc.source, "ep_open_data");
assert.equal(writtenDoc.externalId, "E-10-2025-000001");
assert.equal(writtenDoc.epDocumentNumber, "E-000001/2025");
assert.equal(writtenDoc.procedureType, "non_legislative_procedure");
assert.equal(writtenDoc.metadata?.epFeed, "parliamentary-questions-written");
assert.equal(writtenDoc.metadata?.epEndpoint, "parliamentary-questions");
assert.ok(!writtenDoc.metadata?.pdfUrl, "reds_* distributions stay skipped");

const oralDoc = epOpenDataAdapter.normalizeDocument({
  row: oralRow(),
  feedKey: "parliamentary-questions-oral",
});
assert.equal(oralDoc.documentType, "oral_question");
assert.match(oralDoc.titleNl ?? oralDoc.title, /AI-chips/);

assert.equal(getIngestionRejectReason(writtenDoc), null);
assert.equal(getIngestionRejectReason(oralDoc), null);
const { accepted, rejected } = filterEuDocuments([writtenDoc, oralDoc]);
assert.equal(accepted.length, 2);
assert.equal(rejected.length, 0);

assert.equal(
  EU_DOCUMENT_TYPE_LABELS.written_question,
  "Schriftelijke vraag (EP)",
);
assert.equal(EU_DOCUMENT_TYPE_LABELS.oral_question, "Mondelinge vraag (EP)");

const status = epOpenDataAdapter.getStatus();
assert.match(status.connectionNote ?? "", /parlementaire vragen/i);
assert.equal(status.reliability, "high");

console.log(
  JSON.stringify(
    {
      ok: true,
      sampleAccept: accepted.map((doc) => ({
        externalId: doc.externalId,
        documentType: doc.documentType,
        title: doc.title.slice(0, 80),
        epDocumentNumber: doc.epDocumentNumber,
        publishedAt: doc.publishedAt.slice(0, 10),
      })),
    },
    null,
    2,
  ),
);
