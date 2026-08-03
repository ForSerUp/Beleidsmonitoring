import {
  AUTO_APPLY_CONFIDENCE_THRESHOLD,
  matchDocumentToDossiers,
  suggestDossierLinks,
} from "@/lib/eu/dossier-matching";
import { buildTimelineFromDocuments } from "@/lib/eu/timeline";
import {
  extractComNumberFromText,
  extractProcedureIdFromText,
} from "@/lib/sources/eu/ep-open-data-client";
import type {
  Document,
  DossierDocumentLink,
  DossierIdentifier,
  EpCommittee,
  EuropeanInstitution,
  LegislativeDossier,
} from "@/lib/types";

function isPlausibleProcedureId(procedureId: string | null | undefined): boolean {
  if (!procedureId || procedureId === "onbekend") return false;
  return /^((?:19|20)\d{2})\/\d{1,4}(?:\([A-Z]{2,4}\))?$/i.test(procedureId.trim());
}

function procedureIdFromDocument(document: Document): string | null {
  if (isPlausibleProcedureId(document.procedureId)) return document.procedureId!.trim();
  return extractProcedureIdFromText(
    `${document.title} ${document.bodyText} ${document.summary ?? ""}`,
  );
}

function comNumberFromDocument(document: Document): string | null {
  if (document.comNumber?.trim()) return document.comNumber.trim();
  return extractComNumberFromText(
    `${document.title} ${document.bodyText} ${document.summary ?? ""}`,
  );
}

function newDossierId(): string {
  return `eu-dos-live-${Math.random().toString(36).slice(2, 10)}`;
}

function institutionsFromDocuments(documents: Document[]): EuropeanInstitution[] {
  const set = new Set<EuropeanInstitution>();
  for (const doc of documents) {
    if (doc.organisation) {
      set.add(doc.organisation as EuropeanInstitution);
    }
  }
  return [...set];
}

function refreshDossierMetadata(
  dossier: LegislativeDossier,
  linkedDocs: Document[],
): void {
  if (linkedDocs.length === 0) return;

  const proposal = linkedDocs.find((d) => d.documentType === "commission_proposal");
  const primary = proposal ?? linkedDocs[0];

  if (primary.titleNl) {
    dossier.titleNl = primary.titleNl;
    dossier.title = primary.titleNl;
  } else if (primary.title) {
    dossier.title = primary.title;
  }
  if (primary.titleEn) dossier.titleEn = primary.titleEn;

  if (primary.summary && (!dossier.summary || dossier.summary === dossier.title)) {
    dossier.summary = primary.summary;
  }

  if (!isPlausibleProcedureId(dossier.procedureId)) {
    const recovered = procedureIdFromDocument(primary);
    if (recovered) dossier.procedureId = recovered;
  }
  if (!dossier.comNumber) {
    const recoveredCom = comNumberFromDocument(primary);
    if (recoveredCom) dossier.comNumber = recoveredCom;
  }
  if (!dossier.celexNumber && primary.celexNumber) {
    dossier.celexNumber = primary.celexNumber;
  }
  if (primary.legislativeStage) {
    dossier.currentStage = primary.legislativeStage;
  }

  const institutions = institutionsFromDocuments(linkedDocs);
  if (institutions.length > 0) {
    dossier.institutions = institutions;
  }

  dossier.linkedVoteDocumentIds = linkedDocs
    .filter((d) => ["plenary_vote", "roll_call_vote"].includes(d.documentType as string))
    .map((d) => d.id);
  dossier.linkedDelegatedActIds = linkedDocs
    .filter((d) => d.documentType === "delegated_act")
    .map((d) => d.id);
  dossier.linkedImplementingActIds = linkedDocs
    .filter((d) => d.documentType === "implementing_act")
    .map((d) => d.id);

  const urls = new Set(dossier.officialSourceUrls);
  for (const doc of linkedDocs) {
    if (doc.sourceUrl) urls.add(doc.sourceUrl);
  }
  dossier.officialSourceUrls = [...urls];
}

function linkDocumentToBestDossier(
  document: Document,
  dossiers: LegislativeDossier[],
): { linked: boolean; created: boolean } {
  if (document.dossierId) return { linked: false, created: false };

  const candidates = matchDocumentToDossiers(document, dossiers);
  const best = candidates[0];

  if (best && best.confidence >= AUTO_APPLY_CONFIDENCE_THRESHOLD) {
    document.dossierId = best.dossierId;
    return { linked: true, created: false };
  }

  const created =
    createDossierFromComProposal(document) ??
    createDossierFromProcedureDocument(document) ??
    createDossierFromEpDocument(document);
  if (created) {
    dossiers.push(created);
    document.dossierId = created.id;
    return { linked: true, created: true };
  }

  return { linked: false, created: false };
}

/** EP committee/plenary reports can seed a dossier even without procedureId (INI cases). */
export function createDossierFromEpDocument(
  document: Document,
): LegislativeDossier | null {
  if (document.source !== "ep_open_data" && document.source !== "ep_legislative_observatory") {
    return null;
  }
  const epTypes = new Set([
    "draft_report",
    "committee_report",
    "legislative_resolution",
    "opinion",
    "amendment",
  ]);
  if (!epTypes.has(String(document.documentType))) return null;
  if (!document.title || document.title.length < 20) return null;

  const now = new Date().toISOString();
  const id = newDossierId();
  const procedureId = procedureIdFromDocument(document) ?? "onbekend";
  const comNumber = comNumberFromDocument(document);
  const identifiers: DossierIdentifier[] = [];
  if (procedureId !== "onbekend") {
    identifiers.push({
      id: `${id}-proc`,
      dossierId: id,
      type: "procedure_id",
      value: procedureId,
    });
  }
  if (comNumber) {
    identifiers.push({
      id: `${id}-com`,
      dossierId: id,
      type: "com_number",
      value: comNumber,
    });
  }

  return {
    id,
    title: document.titleNl ?? document.title,
    titleNl: document.titleNl ?? null,
    titleEn: document.titleEn ?? document.title,
    summary: document.summary || document.titleNl || document.titleEn || document.title,
    status: document.euStatus ?? "in_progress",
    currentStage: document.legislativeStage ?? "european_parliament",
    latestDevelopment: document.title,
    latestDevelopmentDate: document.publishedAt,
    procedureId,
    procedureType: document.procedureType ?? "non_legislative_procedure",
    comNumber,
    celexNumber: document.celexNumber ?? null,
    institutions: institutionsFromDocuments([document]),
    responsibleCommittee: (document.committee as EpCommittee | null) ?? null,
    rapporteur: document.rapporteur ?? null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: null,
    nextDeadlineLabel: null,
    linkedDocumentIds: [document.id],
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers,
    timeline: [],
    officialSourceUrls: document.sourceUrl ? [document.sourceUrl] : [],
    createdAt: now,
    updatedAt: now,
  };
}

function comNumberFromCelex(celex: string | null | undefined): string | null {
  if (!celex) return null;
  const match = celex.match(/^5(\d{4})PC(\d+)/i);
  if (!match) return null;
  return `COM(${match[1]}) ${Number(match[2])} final`;
}

/** Reconstruct a dossier shell from documents already tagged with a dossierId. */
function createDossierFromLinkedDocuments(
  dossierId: string,
  documents: Document[],
): LegislativeDossier | null {
  if (documents.length === 0) return null;

  const proposal = documents.find((d) => d.documentType === "commission_proposal");
  const primary = proposal ?? documents[0];
  const fromProposal = proposal ? createDossierFromComProposal(proposal) : null;

  const now = new Date().toISOString();
  const identifiers: DossierIdentifier[] = fromProposal?.identifiers ?? [];

  if (primary.procedureId && primary.procedureId !== "onbekend") {
    identifiers.push({
      id: `${dossierId}-proc`,
      dossierId,
      type: "procedure_id",
      value: primary.procedureId,
    });
  }

  const newest = [...documents].sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  )[0];

  const procedureId =
    procedureIdFromDocument(primary) ??
    (isPlausibleProcedureId(primary.procedureId) ? primary.procedureId! : "onbekend");
  const comNumber =
    comNumberFromDocument(primary) ?? comNumberFromCelex(primary.celexNumber);

  return {
    id: dossierId,
    title: primary.titleNl ?? primary.title,
    titleNl: primary.titleNl ?? null,
    titleEn: primary.titleEn ?? primary.title,
    summary: primary.summary || primary.titleNl || primary.titleEn || primary.title,
    status: primary.euStatus ?? "in_progress",
    currentStage: primary.legislativeStage ?? "commission_proposal",
    latestDevelopment: newest?.title ?? primary.title,
    latestDevelopmentDate: newest?.publishedAt ?? primary.publishedAt,
    procedureId,
    procedureType: primary.procedureType ?? "ordinary_legislative_procedure",
    comNumber,
    celexNumber: primary.celexNumber ?? null,
    institutions: institutionsFromDocuments(documents),
    responsibleCommittee: null,
    rapporteur: null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: primary.consultationDeadline ?? null,
    nextDeadlineLabel: primary.consultationDeadline ? "Consultatiedeadline" : null,
    linkedDocumentIds: documents.map((d) => d.id),
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers,
    timeline: [],
    officialSourceUrls: documents.map((d) => d.sourceUrl).filter(Boolean),
    createdAt: now,
    updatedAt: now,
  };
}

/** EP reports / procedure-linked documents can seed a live dossier shell. */
export function createDossierFromProcedureDocument(
  document: Document,
): LegislativeDossier | null {
  const procedureId = document.procedureId?.trim();
  if (!procedureId || procedureId === "onbekend") return null;

  const now = new Date().toISOString();
  const id = newDossierId();
  const identifiers: DossierIdentifier[] = [
    {
      id: `${id}-proc`,
      dossierId: id,
      type: "procedure_id",
      value: procedureId,
    },
  ];

  if (document.celexNumber) {
    identifiers.push({
      id: `${id}-celex`,
      dossierId: id,
      type: "celex",
      value: document.celexNumber,
    });
  }
  if (document.comNumber) {
    identifiers.push({
      id: `${id}-com`,
      dossierId: id,
      type: "com_number",
      value: document.comNumber,
    });
  }

  return {
    id,
    title: document.titleNl ?? document.title,
    titleNl: document.titleNl ?? null,
    titleEn: document.titleEn ?? document.title,
    summary: document.summary || document.titleNl || document.titleEn || document.title,
    status: document.euStatus ?? "in_progress",
    currentStage: document.legislativeStage ?? "european_parliament",
    latestDevelopment: document.title,
    latestDevelopmentDate: document.publishedAt,
    procedureId,
    procedureType: document.procedureType ?? "ordinary_legislative_procedure",
    comNumber: document.comNumber ?? comNumberFromCelex(document.celexNumber),
    celexNumber: document.celexNumber ?? null,
    institutions: institutionsFromDocuments([document]),
    responsibleCommittee: (document.committee as EpCommittee | null) ?? null,
    rapporteur: null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: document.consultationDeadline ?? null,
    nextDeadlineLabel: document.consultationDeadline ? "Consultatiedeadline" : null,
    linkedDocumentIds: [document.id],
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers,
    timeline: [],
    officialSourceUrls: document.sourceUrl ? [document.sourceUrl] : [],
    createdAt: now,
    updatedAt: now,
  };
}

/** COM proposals with a CELEX can seed a minimal live dossier. */
export function createDossierFromComProposal(document: Document): LegislativeDossier | null {
  if (document.documentType !== "commission_proposal") return null;
  const celex = document.celexNumber ?? null;
  const comNumber = document.comNumber ?? comNumberFromCelex(celex);
  if (!celex && !comNumber) return null;

  const now = new Date().toISOString();
  const id = newDossierId();
  const identifiers: DossierIdentifier[] = [];
  if (celex) {
    identifiers.push({
      id: `${id}-celex`,
      dossierId: id,
      type: "celex",
      value: celex,
    });
  }
  if (comNumber) {
    identifiers.push({
      id: `${id}-com`,
      dossierId: id,
      type: "com_number",
      value: comNumber,
    });
  }
  if (document.cellarUuid) {
    identifiers.push({
      id: `${id}-cellar`,
      dossierId: id,
      type: "cellar_uuid",
      value: document.cellarUuid,
    });
  }

  return {
    id,
    title: document.titleNl ?? document.title,
    titleNl: document.titleNl ?? null,
    titleEn: document.titleEn ?? document.title,
    summary: document.summary || document.titleNl || document.titleEn || document.title,
    status: document.euStatus ?? "in_progress",
    currentStage: document.legislativeStage ?? "commission_proposal",
    latestDevelopment: document.title,
    latestDevelopmentDate: document.publishedAt,
    procedureId: document.procedureId ?? "onbekend",
    procedureType: document.procedureType ?? "ordinary_legislative_procedure",
    comNumber,
    celexNumber: celex,
    institutions: ["Europese Commissie"],
    responsibleCommittee: null,
    rapporteur: null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: document.consultationDeadline ?? null,
    nextDeadlineLabel: document.consultationDeadline ? "Consultatiedeadline" : null,
    linkedDocumentIds: [document.id],
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers,
    timeline: [],
    officialSourceUrls: document.sourceUrl ? [document.sourceUrl] : [],
    createdAt: now,
    updatedAt: now,
  };
}

export interface EuSyncProcessingResult {
  documents: Document[];
  dossiers: LegislativeDossier[];
  autoLinks: DossierDocumentLink[];
  pendingLinks: DossierDocumentLink[];
  dossiersCreated: number;
  documentsLinked: number;
}

function ensureDossiersFromDocumentLinks(
  allDocs: Document[],
  dossiers: LegislativeDossier[],
): void {
  const dossierIds = new Set(dossiers.map((d) => d.id));
  const byDossierId = new Map<string, Document[]>();

  for (const doc of allDocs) {
    if (!doc.dossierId) continue;
    const list = byDossierId.get(doc.dossierId) ?? [];
    list.push(doc);
    byDossierId.set(doc.dossierId, list);
  }

  for (const [dossierId, docs] of byDossierId) {
    if (dossierIds.has(dossierId)) continue;
    const reconstructed = createDossierFromLinkedDocuments(dossierId, docs);
    if (reconstructed) {
      dossiers.push(reconstructed);
      dossierIds.add(dossierId);
    }
  }
}

export function processEuSyncDocuments(
  documents: Document[],
  existingDocuments: Document[],
  existingDossiers: LegislativeDossier[],
): EuSyncProcessingResult {
  const dossiers = [...existingDossiers];
  let dossiersCreated = 0;
  let documentsLinked = 0;

  const processedDocs = documents.map((doc) => ({ ...doc }));

  const allDocs = [
    ...existingDocuments.filter(
      (doc) => !processedDocs.some((incoming) => incoming.id === doc.id),
    ),
    ...processedDocs,
  ];

  ensureDossiersFromDocumentLinks(allDocs, dossiers);

  for (const document of processedDocs) {
    const result = linkDocumentToBestDossier(document, dossiers);
    if (result.linked) {
      documentsLinked += 1;
      if (result.created) dossiersCreated += 1;
    }
  }

  for (const document of allDocs) {
    if (document.dossierId) continue;
    const result = linkDocumentToBestDossier(document, dossiers);
    if (result.linked) {
      documentsLinked += 1;
      if (result.created) dossiersCreated += 1;
    }
  }

  const docsByDossierId = new Map<string, Document[]>();
  for (const doc of allDocs) {
    if (!doc.dossierId) continue;
    const list = docsByDossierId.get(doc.dossierId);
    if (list) list.push(doc);
    else docsByDossierId.set(doc.dossierId, [doc]);
  }

  for (const dossier of dossiers) {
    const linkedDocs = docsByDossierId.get(dossier.id) ?? [];
    dossier.linkedDocumentIds = [...new Set(linkedDocs.map((doc) => doc.id))];
    refreshDossierMetadata(dossier, linkedDocs);
    dossier.timeline = buildTimelineFromDocuments(dossier, linkedDocs);
    if (linkedDocs.length > 0) {
      const newest = [...linkedDocs].sort((a, b) =>
        b.publishedAt.localeCompare(a.publishedAt),
      )[0];
      if (newest) {
        dossier.latestDevelopment = newest.titleNl ?? newest.title;
        dossier.latestDevelopmentDate = newest.publishedAt;
      }
    }
    dossier.updatedAt = new Date().toISOString();
  }

  const suggestions = suggestDossierLinks(
    allDocs.filter((doc) => !doc.dossierId),
    dossiers,
  );
  const autoLinks = suggestions.filter((link) => link.reviewed);
  const pendingLinks = suggestions.filter((link) => !link.reviewed);

  return {
    documents: processedDocs.length > 0 ? processedDocs : allDocs,
    dossiers,
    autoLinks,
    pendingLinks,
    dossiersCreated,
    documentsLinked,
  };
}

/** Rebuild dossier catalog from all stored EU documents (client-side after sync/hydrate). */
export function rebuildEuDossiersFromDocuments(
  documents: Document[],
  existingDossiers: LegislativeDossier[] = [],
): LegislativeDossier[] {
  const liveDocs = documents.filter((doc) => !doc.metadata.isDemoSeed);
  if (liveDocs.length === 0) return existingDossiers;

  const liveDossiers = existingDossiers.filter(
    (d) => d.id.startsWith("eu-dos-live-") || isPersistedDossierId(d.id),
  );
  const result = processEuSyncDocuments([], liveDocs, liveDossiers);
  return result.dossiers;
}

function isPersistedDossierId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id,
  );
}
