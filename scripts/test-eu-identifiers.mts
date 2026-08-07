/**
 * Offline verification for EU identifier harden (no network / secrets).
 * Run: npx tsx scripts/test-eu-identifiers.mts
 */
import assert from "node:assert/strict";
import {
  celexNumbersMatch,
  comNumbersMatch,
  isPlausibleProcedureId,
  normalizeComNumber,
  preferProcedureId,
  procedureIdsMatch,
  normalizeCelex,
} from "../src/lib/eu/identifiers.ts";
import { dedupKeyForDocument, deduplicateEuDocuments } from "../src/lib/eu/dedup.ts";
import {
  filterEuDocuments,
  getIngestionRejectReason,
  isSigOnlyTitle,
} from "../src/lib/eu/ingestion.ts";
import { matchDocumentToDossiers } from "../src/lib/eu/dossier-matching.ts";
import {
  extractProcedureIdFromText,
  isOjActCitationContext,
} from "../src/lib/sources/eu/ep-open-data-client.ts";
import {
  CELLAR_COMITOLOGY_RESOURCE_TYPES,
  CELLAR_DELEGATED_RESOURCE_TYPES,
  buildComitologyQuery,
  buildDelegatedActsQuery,
} from "../src/lib/sources/eu/cellar-extended-sparql.ts";
import type { Document, LegislativeDossier } from "../src/lib/types/index.ts";

function baseDoc(overrides: Partial<Document>): Document {
  return {
    id: "test-1",
    externalId: "ext-1",
    source: "eur_lex",
    title: "Proposal for a regulation on due diligence",
    titleEn: "Proposal for a regulation on due diligence",
    titleNl: null,
    documentType: "commission_proposal",
    publishedAt: "2024-01-15T00:00:00.000Z",
    modifiedAt: "2024-01-15T00:00:00.000Z",
    organisation: "Europese Commissie",
    author: "Europese Commissie",
    summary: "Test",
    bodyText: "Test",
    sourceUrl: "https://eur-lex.europa.eu/",
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {},
    createdAt: "2024-01-15T00:00:00.000Z",
    monitoringArea: "EU",
    ...overrides,
  };
}

function baseDossier(overrides: Partial<LegislativeDossier>): LegislativeDossier {
  return {
    id: "eu-dos-live-test",
    title: "Due diligence",
    titleNl: "Due diligence",
    titleEn: "Due diligence",
    summary: "Test dossier",
    status: "in_progress",
    currentStage: "commission_proposal",
    latestDevelopment: "Test",
    latestDevelopmentDate: "2024-01-15T00:00:00.000Z",
    procedureId: "2022/0051(COD)",
    procedureType: "ordinary_legislative_procedure",
    comNumber: "COM(2022) 71",
    celexNumber: "52022PC0071",
    institutions: ["Europese Commissie"],
    responsibleCommittee: null,
    rapporteur: null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: null,
    nextDeadlineLabel: null,
    linkedDocumentIds: [],
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers: [
      { id: "i1", dossierId: "eu-dos-live-test", type: "procedure_id", value: "2022/0051(COD)" },
      { id: "i2", dossierId: "eu-dos-live-test", type: "com_number", value: "COM(2022) 71 final" },
      { id: "i3", dossierId: "eu-dos-live-test", type: "celex", value: "52022PC0071" },
    ],
    timeline: [],
    officialSourceUrls: [],
    createdAt: "2024-01-15T00:00:00.000Z",
    updatedAt: "2024-01-15T00:00:00.000Z",
    ...overrides,
  };
}

// --- identifiers ---
assert.equal(isPlausibleProcedureId("2022/0051(COD)"), true);
assert.equal(isPlausibleProcedureId("onbekend"), false);
assert.equal(isPlausibleProcedureId("0193/2025"), false); // year too low / C-doc lookalike rejected by year floor? 0193 → not 19xx/20xx
assert.equal(procedureIdsMatch("2022/0051(COD)", "2022/51"), true);
assert.equal(procedureIdsMatch("2022/0051(COD)", "2022/0051(INI)"), false);
assert.equal(comNumbersMatch("COM(2022) 71 final", "COM(2022) 71"), true);
assert.equal(normalizeComNumber("COM (2022) 0071 final"), "COM(2022) 71");
assert.equal(celexNumbersMatch("52022PC0071", "52022pc0071"), true);
assert.equal(preferProcedureId("2022/0051", "2022/0051(COD)"), "2022/0051(COD)");

// --- SIG / ingestion ---
assert.equal(isSigOnlyTitle("L_202690629_SIG"), true);
assert.equal(isSigOnlyTitle("L_202690673SIG"), true);
assert.equal(isSigOnlyTitle("Proposal on sustainability"), false);

const sigDoc = baseDoc({
  source: "official_journal",
  title: "L_202690629_SIG",
  titleEn: "L_202690629_SIG",
  celexNumber: null,
});
assert.equal(getIngestionRejectReason(sigDoc)?.code, "sig_only_title");

const compactSig = baseDoc({
  source: "official_journal",
  title: "L_202690673SIG",
  titleEn: "L_202690673SIG",
  celexNumber: "32023R2782R(03)",
});
assert.equal(getIngestionRejectReason(compactSig)?.code, "sig_only_title");

const proxyNoise = baseDoc({
  id: "proxy-1",
  source: "council_register",
  title: "Note",
  titleEn: "Note",
  titleNl: null,
  celexNumber: null,
  comNumber: null,
  procedureId: null,
  cellarUuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
});
assert.equal(getIngestionRejectReason(proxyNoise)?.code, "proxy_noise");

const proxyKeep = baseDoc({
  id: "proxy-2",
  source: "council_register",
  title: "Note from the Presidency on the state of play of trilogue negotiations",
  titleEn: "Note from the Presidency on the state of play of trilogue negotiations",
  titleNl: null,
  celexNumber: null,
  comNumber: null,
  procedureId: null,
  cellarUuid: "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee",
});
assert.equal(getIngestionRejectReason(proxyKeep), null);

const implKeep = baseDoc({
  id: "proxy-3",
  source: "comitology_register",
  title: "Implementing Regulation laying down rules for sustainability reporting",
  titleEn: "Implementing Regulation laying down rules for sustainability reporting",
  titleNl: null,
  celexNumber: null,
  comNumber: null,
  procedureId: null,
  cellarUuid: "cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee",
});
assert.equal(getIngestionRejectReason(implKeep), null);

const implRectKeep = baseDoc({
  id: "proxy-4",
  source: "comitology_register",
  title: "EUR-Lex 32023R2782R(03)",
  titleEn: "EUR-Lex 32023R2782R(03)",
  titleNl: null,
  celexNumber: "32023R2782R(03)",
  comNumber: null,
  procedureId: null,
  cellarUuid: "dddddddd-bbbb-cccc-dddd-eeeeeeeeeeee",
});
assert.equal(normalizeCelex("32023R2782R(03)"), "32023R2782R(03)");
assert.equal(getIngestionRejectReason(implRectKeep), null);

const { accepted, rejected } = filterEuDocuments([
  baseDoc({
    id: "ok",
    celexNumber: "52022PC0071",
    comNumber: "COM(2022) 71",
  }),
  sigDoc,
  proxyNoise,
]);
assert.equal(accepted.length, 1);
assert.equal(rejected.length, 2);

// --- matching ---
const dossier = baseDossier({});
const bareProcDoc = baseDoc({
  id: "ep-1",
  source: "ep_open_data",
  procedureId: "2022/0051",
  celexNumber: null,
  comNumber: null,
});
const matches = matchDocumentToDossiers(bareProcDoc, [dossier]);
assert.equal(matches[0]?.matchedBy, "procedure_id");
assert.ok((matches[0]?.confidence ?? 0) >= 0.9);

const comVariant = baseDoc({
  id: "com-1",
  procedureId: null,
  celexNumber: null,
  comNumber: "COM(2022) 71 final",
});
assert.equal(matchDocumentToDossiers(comVariant, [dossier])[0]?.matchedBy, "com_number");

// --- dedup ---
const a = baseDoc({
  id: "eur_lex-52022PC0071",
  source: "eur_lex",
  celexNumber: "52022PC0071",
  procedureId: null,
});
const b = baseDoc({
  id: "cellar-52022PC0071",
  source: "cellar",
  celexNumber: "52022pc0071",
  procedureId: "2022/0051(COD)",
});
assert.equal(dedupKeyForDocument(a), dedupKeyForDocument(b));
const { toUpsert, duplicates } = deduplicateEuDocuments([b], [a]);
assert.equal(duplicates.length, 1);
assert.equal(toUpsert.length, 1);
assert.equal(toUpsert[0]?.source, "eur_lex"); // higher priority
assert.equal(toUpsert[0]?.procedureId, "2022/0051(COD)"); // merged from cellar

// --- OJ citation must not become procedure id ---
assert.equal(
  extractProcedureIdFromText(
    "Richtlijn (EU) 2015/2302 van het Europees Parlement",
    null,
    { allowBare: false },
  ),
  null,
);
assert.equal(
  extractProcedureIdFromText(
    "Uitvoeringsverordening (EU) 2026/1925 van de Commissie",
  ),
  null,
);
assert.equal(
  extractProcedureIdFromText("Procedure 2022/0051(COD) — first reading"),
  "2022/0051(COD)",
);
assert.equal(
  isOjActCitationContext(
    "Regulation (EU) 2018/274 as regards",
    "Regulation (EU) 2018/274 as regards".indexOf("2018/274"),
  ),
  true,
);

// --- Cellar resource-type queries must use _DEL / explicit IMPL codes ---
assert.ok(CELLAR_DELEGATED_RESOURCE_TYPES.includes("REG_DEL"));
assert.ok(!CELLAR_DELEGATED_RESOURCE_TYPES.some((c) => c.includes("DELEG")));
assert.ok(CELLAR_COMITOLOGY_RESOURCE_TYPES.includes("REG_IMPL"));
assert.ok(!CELLAR_COMITOLOGY_RESOURCE_TYPES.includes("MEAS_NATION_IMPL" as never));
const delegQ = buildDelegatedActsQuery({ dateFrom: "2025-01-01", limit: 5 });
assert.ok(delegQ.includes("REG_DEL"));
assert.ok(!delegQ.includes("DELEG"));
const implQ = buildComitologyQuery({ dateFrom: "2025-01-01", limit: 5 });
assert.ok(implQ.includes("REG_IMPL"));
assert.ok(!implQ.includes('CONTAINS(STR(?rtype), "IMPL")'));

console.log("OK — EU identifier / filter / dedup / matching checks passed");
