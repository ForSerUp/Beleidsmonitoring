import {
  fetchEpDocumentDetail,
  extractProcedureIdFromEpRow,
  extractComNumberFromEpRow,
  epTitlesFromRow,
} from "../src/lib/sources/eu/ep-open-data-client.ts";
import { enrichDossierFromSources, comNumberToCelex } from "../src/lib/eu/dossier-enrich.ts";
import type { Document, LegislativeDossier } from "../src/lib/types/index.ts";

async function main() {
  const d = await fetchEpDocumentDetail("A-10-2026-0069");
  if (!d) {
    console.log("NO DETAIL for A-10-2026-0069");
    return;
  }
  const titles = epTitlesFromRow(d);
  const proc = extractProcedureIdFromEpRow(d);
  const com = extractComNumberFromEpRow(d);
  console.log({
    process_id: d.process_id,
    process_type: d.process_type,
    identifier: d.identifier,
    label: d.label,
    proc,
    com,
    celex: comNumberToCelex(com),
    title: titles.title?.slice(0, 220),
  });

  const seed: Document = {
    id: "ep-od-A-10-2026-0069",
    externalId: String(d.identifier ?? "A-10-2026-0069"),
    source: "ep_open_data",
    title: titles.title,
    titleNl: titles.titleNl,
    titleEn: titles.titleEn,
    documentType: "committee_report",
    publishedAt: d.document_date ?? "2026-03-26",
    modifiedAt: d.document_date ?? "2026-03-26",
    organisation: "Europees Parlement",
    author: "Europees Parlement",
    summary: titles.title,
    bodyText: [titles.title, titles.titleNl, titles.titleEn, proc, com].filter(Boolean).join(". "),
    sourceUrl: "https://data.europarl.europa.eu/",
    topics: [],
    politicalParty: null,
    politician: null,
    committee: "INTA",
    metadata: { liveSource: true },
    createdAt: d.document_date ?? "2026-03-26",
    monitoringArea: "EU",
    epDocumentNumber: typeof d.label === "string" ? d.label : "A-10-2026-0069",
    procedureId: proc ?? undefined,
    comNumber: com ?? undefined,
    procedureType: "ordinary_legislative_procedure",
    accessStatus: "public",
    euStatus: "in_progress",
    dossierId: "audit-customs",
  };

  const dossier: LegislativeDossier = {
    id: "audit-customs",
    title: seed.title,
    titleNl: seed.titleNl ?? seed.title,
    titleEn: seed.titleEn ?? null,
    procedureId: proc ?? "onbekend",
    procedureType: "ordinary_legislative_procedure",
    currentStage: "european_parliament",
    status: "in_progress",
    leadInstitution: "european_parliament",
    responsibleCommittee: "INTA",
    rapporteur: null,
    comNumber: com ?? null,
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

  // Simulate production bug: wrong procedure, no COM on dossier
  const buggyDossier = {
    ...dossier,
    procedureId: "0193/2025(COD)",
    comNumber: null,
  };
  const buggySeed = { ...seed, procedureId: "0193/2025(COD)", comNumber: undefined };

  console.log("\n=== BUGGY stored ids (what UI may have) ===");
  let res = await enrichDossierFromSources(
    {
      dossierId: buggyDossier.id,
      procedureId: buggyDossier.procedureId,
      title: buggyDossier.titleNl,
      titleEn: buggyDossier.titleEn,
      committee: "INTA",
      seedEpIdentifiers: [buggySeed.externalId],
    },
    [buggySeed],
    [buggyDossier],
  );
  console.log({
    fetched: res.fetched,
    linked: res.linked,
    sources: res.sources,
    proc: res.dossier?.procedureId,
    com: res.dossier?.comNumber,
    celex: res.dossier?.celexNumber,
  });
  for (const a of res.attempts) {
    console.log(`  ${a.source}: ${a.status} n=${a.fetched} ${a.detail ?? ""}`);
  }
  console.log(
    "docs",
    res.documents.map(
      (x) =>
        `${x.documentType}|${x.source}|${x.celexNumber ?? x.comNumber ?? x.procedureId ?? ""}|${x.title.slice(0, 50)}`,
    ),
  );

  console.log("\n=== CURRENT extractors on seed ===");
  res = await enrichDossierFromSources(
    {
      dossierId: dossier.id,
      procedureId: dossier.procedureId,
      comNumber: dossier.comNumber,
      title: dossier.titleNl,
      titleEn: dossier.titleEn,
      committee: "INTA",
      seedEpIdentifiers: [seed.externalId],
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
  });
  for (const a of res.attempts) {
    console.log(`  ${a.source}: ${a.status} n=${a.fetched} ${a.detail ?? ""}`);
  }
  console.log(
    "docs",
    res.documents.map(
      (x) =>
        `${x.documentType}|${x.source}|${x.celexNumber ?? x.comNumber ?? x.procedureId ?? ""}|${x.title.slice(0, 50)}`,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
