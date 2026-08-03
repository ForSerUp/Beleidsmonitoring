import {
  EU_DOCUMENT_TYPE_LABELS,
  LEGISLATIVE_STAGE_LABELS,
} from "@/lib/eu/constants";
import type {
  Document,
  DossierTimelineEvent,
  EuDocumentType,
  EuropeanInstitution,
  LegislativeDossier,
  LegislativeStage,
} from "@/lib/types";

const INSTITUTION_NL: Partial<Record<EuropeanInstitution, string>> = {
  "Europese Commissie": "Europese Commissie",
  "Europees Parlement": "Europees Parlement",
  "Raad van de Europese Unie": "Raad van de EU",
  "Publications Office": "Publicatiebureau EU",
};

const TIMELINE_DOC_TYPES = new Set<EuDocumentType>([
  "call_for_evidence",
  "public_consultation",
  "impact_assessment",
  "commission_proposal",
  "com_document",
  "staff_working_document",
  "draft_report",
  "committee_report",
  "opinion",
  "amendment",
  "legislative_resolution",
  "plenary_vote",
  "roll_call_vote",
  "council_document",
  "presidency_compromise",
  "general_approach",
  "provisional_agreement",
  "delegated_act",
  "implementing_act",
  "official_journal_publication",
  "consolidated_text",
]);

function formatInstitution(
  organisation: string | null | undefined,
): EuropeanInstitution | null {
  if (!organisation) return null;
  return organisation as EuropeanInstitution;
}

function eventDescription(document: Document): string {
  const stage = document.legislativeStage as LegislativeStage | undefined;
  const stageLabel = stage ? LEGISLATIVE_STAGE_LABELS[stage] : null;
  const typeLabel =
    EU_DOCUMENT_TYPE_LABELS[document.documentType as EuDocumentType] ??
    String(document.documentType);
  const title = document.titleNl ?? document.titleEn ?? document.title;
  if (stageLabel && stageLabel !== typeLabel) {
    return `${stageLabel} — ${title}`;
  }
  return `${typeLabel}: ${title}`;
}

/** Removes duplicate timeline entries (same document or same date+description). */
export function dedupeTimelineEvents(
  events: DossierTimelineEvent[],
): DossierTimelineEvent[] {
  const seen = new Set<string>();
  const result: DossierTimelineEvent[] = [];

  for (const event of events) {
    const key = event.documentId
      ? `doc:${event.documentId}`
      : `evt:${event.date}:${event.description}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(event);
  }

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Builds a timeline from any document set (e.g. procedure-related docs without
 * a formal dossier link). Each event maps 1:1 to a stored document.
 */
export function buildTimelineFromDocumentSet(
  contextId: string,
  documents: Document[],
): DossierTimelineEvent[] {
  const linked = documents
    .filter((doc) => TIMELINE_DOC_TYPES.has(doc.documentType as EuDocumentType))
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

  const events = linked.map((doc) => {
    const institution = formatInstitution(doc.organisation);
    return {
      id: `tl-${contextId}-${doc.id}`,
      dossierId: contextId,
      date: doc.publishedAt.slice(0, 10),
      eventType: doc.legislativeStage ?? doc.documentType,
      description: eventDescription(doc),
      institution,
      documentId: doc.id,
      officialSourceUrl: doc.sourceUrl,
      sourceUrl: doc.sourceUrl,
      aiEnhanced: false,
    };
  });

  return dedupeTimelineEvents(events);
}

/**
 * Builds a dossier timeline strictly from linked official documents.
 * No AI-invented events — each entry maps 1:1 to a stored document.
 */
export function buildTimelineFromDocuments(
  dossier: LegislativeDossier,
  documents: Document[],
): DossierTimelineEvent[] {
  const linked = documents
    .filter((doc) => doc.dossierId === dossier.id)
    .filter((doc) => TIMELINE_DOC_TYPES.has(doc.documentType as EuDocumentType));

  return buildTimelineFromDocumentSet(dossier.id, linked);
}

export function institutionDisplayLabel(
  institution: EuropeanInstitution | null | undefined,
): string | null {
  if (!institution) return null;
  return INSTITUTION_NL[institution] ?? institution;
}
