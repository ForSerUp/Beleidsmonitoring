import {
  celexNumbersMatch,
  comNumbersMatch,
  isPlausibleProcedureId,
  procedureIdsMatch,
} from "@/lib/eu/identifiers";
import {
  getDocumentsForDossier,
  getEuDocuments,
  getEuDossierById,
  getEuDossiers,
} from "@/lib/eu/store";
import {
  buildTimelineFromDocumentSet,
  buildTimelineFromDocuments,
} from "@/lib/eu/timeline";
import type {
  Document,
  DossierTimelineEvent,
  EpCommittee,
  EuropeanInstitution,
  LegislativeDossier,
  LegislativeStage,
} from "@/lib/types";

function documentsMatchIdentifiers(a: Document, b: Document): boolean {
  if (
    isPlausibleProcedureId(a.procedureId) &&
    isPlausibleProcedureId(b.procedureId) &&
    procedureIdsMatch(a.procedureId, b.procedureId)
  ) {
    return true;
  }
  if (celexNumbersMatch(a.celexNumber, b.celexNumber)) return true;
  if (comNumbersMatch(a.comNumber, b.comNumber)) return true;
  return false;
}

function findRelatedDocuments(document: Document): Document[] {
  const all = getEuDocuments().filter((doc) => doc.id !== document.id);
  return all
    .filter((candidate) => documentsMatchIdentifiers(document, candidate))
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
}

function findDossierForDocument(document: Document): LegislativeDossier | null {
  if (document.dossierId) {
    const linked = getEuDossierById(document.dossierId);
    if (linked) return linked;
  }

  if (isPlausibleProcedureId(document.procedureId)) {
    const byProc = getEuDossiers().find((d) =>
      procedureIdsMatch(d.procedureId, document.procedureId),
    );
    if (byProc) return byProc;
  }

  if (document.celexNumber?.trim()) {
    const byCelex = getEuDossiers().find((d) =>
      celexNumbersMatch(d.celexNumber, document.celexNumber),
    );
    if (byCelex) return byCelex;
  }

  if (document.comNumber?.trim()) {
    const byCom = getEuDossiers().find((d) =>
      comNumbersMatch(d.comNumber, document.comNumber),
    );
    if (byCom) return byCom;
  }

  return null;
}

export interface EuDocumentActors {
  institutions: EuropeanInstitution[];
  committee: string | null;
  committeeLabel: string | null;
  rapporteur: string | null;
  rapporteurGroup: string | null;
  leadDg: string | null;
}

export interface EuDocumentContext {
  dossier: LegislativeDossier | null;
  relatedDocuments: Document[];
  timelineEvents: DossierTimelineEvent[];
  currentStage: LegislativeStage | null;
  hasIdentifiers: boolean;
  actors: EuDocumentActors;
}

export function resolveEuDocumentContext(document: Document): EuDocumentContext {
  const dossier = findDossierForDocument(document);
  const relatedFromIds = findRelatedDocuments(document);

  const relatedDocuments = dossier
    ? getDocumentsForDossier(dossier.id)
    : relatedFromIds.length > 0
      ? [document, ...relatedFromIds]
      : [document];

  const uniqueRelated = [
    ...new Map(relatedDocuments.map((doc) => [doc.id, doc])).values(),
  ].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

  const timelineEvents = dossier
    ? buildTimelineFromDocuments(dossier, uniqueRelated)
    : buildTimelineFromDocumentSet(`ctx-${document.id}`, uniqueRelated);

  const institutions = new Set<EuropeanInstitution>();
  if (document.organisation) {
    institutions.add(document.organisation as EuropeanInstitution);
  }
  for (const doc of uniqueRelated) {
    if (doc.organisation) {
      institutions.add(doc.organisation as EuropeanInstitution);
    }
  }
  if (dossier) {
    for (const inst of dossier.institutions) {
      institutions.add(inst);
    }
  }

  const committeeCode =
    dossier?.responsibleCommittee ??
    (document.committee as EpCommittee | null) ??
    null;

  const leadDg =
    typeof document.metadata.leadDg === "string"
      ? document.metadata.leadDg
      : typeof document.metadata.dg === "string"
        ? document.metadata.dg
        : null;

  const currentStage =
    dossier?.currentStage ?? document.legislativeStage ?? null;

  const hasIdentifiers = Boolean(
    isPlausibleProcedureId(document.procedureId) ||
      document.celexNumber?.trim() ||
      document.comNumber?.trim(),
  );

  return {
    dossier,
    relatedDocuments: uniqueRelated,
    timelineEvents,
    currentStage,
    hasIdentifiers,
    actors: {
      institutions: [...institutions],
      committee: committeeCode,
      committeeLabel: committeeCode,
      rapporteur: dossier?.rapporteur ?? document.rapporteur ?? null,
      rapporteurGroup: dossier?.rapporteurGroup ?? document.politicalGroup ?? null,
      leadDg,
    },
  };
}

export function euDocumentDisplayTitle(document: Document): string {
  return document.titleNl?.trim() || document.titleEn?.trim() || document.title;
}
