/**
 * POST production enrich for the US customs dossier seed (no secrets).
 */
const seed = {
  id: "ep-od-A-10-2026-0069",
  externalId: "A-10-2026-0069",
  source: "ep_open_data",
  title:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten van Amerika",
  titleNl:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten van Amerika",
  titleEn: null,
  documentType: "draft_report",
  publishedAt: "2026-03-26",
  modifiedAt: "2026-03-26",
  organisation: "Europees Parlement",
  author: "Europees Parlement",
  summary:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten van Amerika",
  bodyText:
    "Aanpassing van de douanerechten op de invoer van bepaalde goederen van oorsprong uit de Verenigde Staten van Amerika",
  sourceUrl: "https://data.europarl.europa.eu/",
  topics: [],
  politicalParty: null,
  politician: null,
  committee: "INTA",
  metadata: { liveSource: true },
  createdAt: "2026-03-26",
  monitoringArea: "EU",
  epDocumentNumber: "A10-0069/2026",
  procedureId: "onbekend",
  procedureType: "ordinary_legislative_procedure",
  accessStatus: "public",
  euStatus: "in_progress",
  dossierId: "audit-customs-live",
};

const dossier = {
  id: "audit-customs-live",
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

const url = process.argv[2] || "https://beleidsmonitor.vercel.app/api/eu/dossier/enrich";

const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    dossierId: dossier.id,
    procedureId: dossier.procedureId,
    title: dossier.titleNl,
    committee: "INTA",
    seedEpIdentifiers: [seed.externalId, seed.epDocumentNumber],
    existingDocuments: [seed],
    existingDossiers: [dossier],
    persist: false,
  }),
  signal: AbortSignal.timeout(120_000),
});

const text = await res.text();
let data;
try {
  data = JSON.parse(text);
} catch {
  console.log("HTTP", res.status, text.slice(0, 400));
  process.exit(1);
}

console.log("HTTP", res.status, "ok", data.ok);
console.log({
  fetched: data.fetched,
  linked: data.linked,
  sources: data.sources,
  proc: data.dossier?.procedureId,
  com: data.dossier?.comNumber,
  celex: data.dossier?.celexNumber,
});
for (const a of data.attempts ?? []) {
  console.log(`  ${a.source}: ${a.status} n=${a.fetched} ${a.detail ?? ""}`);
}
console.log(
  "docs",
  (data.documents ?? []).map(
    (d) =>
      `${d.documentType}|${d.source}|${d.celexNumber ?? d.comNumber ?? d.procedureId ?? ""}|${String(d.title).slice(0, 55)}`,
  ),
);
