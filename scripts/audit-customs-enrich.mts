import { enrichDossierFromSources } from "../src/lib/eu/dossier-enrich.ts";
import {
  extractComNumberFromEpRow,
  extractProcedureIdFromEpRow,
  fetchEpDocumentDetail,
} from "../src/lib/sources/eu/ep-open-data-client.ts";
import type { Document, LegislativeDossier } from "../src/lib/types/index.ts";

const detail = await fetchEpDocumentDetail("A-10-2026-0069");
console.log("from detail", {
  proc: detail ? extractProcedureIdFromEpRow(detail) : null,
  com: detail ? extractComNumberFromEpRow(detail) : null,
});

const seed: Document = {
  id: "ep-od-A-10-2026-0069",
  externalId: "A-10-2026-0069",
  source: "ep_open_data",
  title:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten",
  titleNl:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten",
  titleEn: null,
  documentType: "draft_report",
  publishedAt: "2026-03-26",
  modifiedAt: "2026-03-26",
  organisation: "Europees Parlement",
  author: "Europees Parlement",
  summary: "Draft report",
  bodyText: "Draft report without identifiers",
  sourceUrl: "https://data.europarl.europa.eu/",
  topics: [],
  politicalParty: null,
  politician: null,
  committee: "INTA",
  metadata: { liveSource: true },
  createdAt: "2026-03-26",
  monitoringArea: "EU",
  epDocumentNumber: "A10-0069/2026",
  procedureType: "ordinary_legislative_procedure",
  accessStatus: "public",
  euStatus: "in_progress",
  dossierId: "audit-customs",
};

const dossier: LegislativeDossier = {
  id: "audit-customs",
  title: seed.title,
  titleNl: seed.titleNl,
  titleEn: null,
  procedureId: "onbekend",
  procedureType: "ordinary_legislative_procedure",
  currentStage: "european_parliament",
  status: "in_progress",
  leadInstitution: "european_parliament",
  responsibleCommittee: "INTA",
  rapporteur: null,
  comNumber: null,
  celexNumber: null,
  summary: seed.title,
  policyAreas: [],
  documentIds: [seed.id],
  timelineEventIds: [],
  officialSourceUrls: [],
  createdAt: seed.publishedAt,
  updatedAt: seed.publishedAt,
  identifiers: [],
};

const res = await enrichDossierFromSources(
  {
    dossierId: dossier.id,
    procedureId: "onbekend",
    title: dossier.titleNl,
    committee: "INTA",
    seedEpIdentifiers: [seed.externalId, seed.epDocumentNumber!],
  },
  [seed],
  [dossier],
);

console.log({
  fetched: res.fetched,
  linked: res.linked,
  sources: res.sources,
  proc: res.dossier?.procedureId,
  com: res.dossier?.comNumber,
  celex: res.dossier?.celexNumber,
  type: res.dossier?.procedureType,
});
for (const a of res.attempts) {
  console.log(`  ${a.source}: ${a.status} n=${a.fetched} ${a.detail ?? ""}`);
}
console.log(
  "docs",
  res.documents.map(
    (d) => `${d.documentType}|${d.source}|${d.celexNumber ?? d.comNumber ?? ""}|${d.title.slice(0, 50)}`,
  ),
);
