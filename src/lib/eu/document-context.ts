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

function normalizeProcedureId(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  return value.trim().toLowerCase();
}

function documentsMatchIdentifiers(a: Document, b: Document): boolean {
  const procA = normalizeProcedureId(a.procedureId);
  const procB = normalizeProcedureId(b.procedureId);
  if (procA && procB && procA === procB) return true;

  const celexA = a.celexNumber?.trim().toLowerCase();
  const celexB = b.celexNumber?.trim().toLowerCase();
  if (celexA && celexB && celexA === celexB) return true;

  const comA = a.comNumber?.trim().toLowerCase();
  const comB = b.comNumber?.trim().toLowerCase();
  if (comA && comB && comA === comB) return true;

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

  const proc = normalizeProcedureId(document.procedureId);
  if (proc) {
    const byProc = getEuDossiers().find(
      (d) => normalizeProcedureId(d.procedureId) === proc,
    );
    if (byProc) return byProc;
  }

  const celex = document.celexNumber?.trim().toLowerCase();
  if (celex) {
    const byCelex = getEuDossiers().find(
      (d) => d.celexNumber?.trim().toLowerCase() === celex,
    );
    if (byCelex) return byCelex;
  }

  const com = document.comNumber?.trim().toLowerCase();
  if (com) {
    const byCom = getEuDossiers().find(
      (d) => d.comNumber?.trim().toLowerCase() === com,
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
    document.procedureId?.trim() ||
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
