import type {
  AccessStatus,
  Document,
  DocumentSource,
  DocumentType,
  DossierIdentifier,
  DossierTimelineEvent,
  EpCommittee,
  EuDocumentType,
  EuPolicyArea,
  EuStatus,
  EuropeanInstitution,
  LegislativeDossier,
  LegislativeStage,
  ListDocument,
  Monitor,
  MonitorFilter,
  MonitoringArea,
  Notification,
  Organisation,
  ProcedureType,
  SavedList,
  Topic,
  UserFeedback,
  UserProfile,
} from "@/lib/types";
import { resolveTweedeKamerSourceUrl } from "@/lib/sources/tweede-kamer";
import {
  formatEpProcedureId,
  resolveEpPdfUrl,
  resolveEpSourceUrl,
} from "@/lib/sources/eu/ep-open-data-client";

/** Row shapes as returned by PostgREST for the `bm_*` tables. */
export interface BmDocumentRow {
  id: string;
  external_id: string;
  source: string;
  title: string;
  document_type: string;
  published_at: string;
  modified_at: string;
  organisation: string;
  author: string | null;
  summary: string;
  body_text: string;
  source_url: string;
  political_party: string | null;
  politician: string | null;
  committee: string | null;
  metadata: Record<string, string | number | boolean | null> | null;
  created_at: string;
  monitoring_area?: string | null;
  title_nl?: string | null;
  title_en?: string | null;
  procedure_id?: string | null;
  com_number?: string | null;
  celex_number?: string | null;
  swd_number?: string | null;
  cellar_uuid?: string | null;
  ep_document_number?: string | null;
  council_document_number?: string | null;
  act_id?: string | null;
  dossier_id?: string | null;
  legislative_stage?: string | null;
  procedure_type?: string | null;
  access_status?: string | null;
  eu_status?: string | null;
  rapporteur?: string | null;
  political_group?: string | null;
  vote_type?: string | null;
  consultation_deadline?: string | null;
  bm_document_topics?: { topic: string }[] | null;
}

export interface BmEuDossierRow {
  id: string;
  external_key: string;
  title: string;
  title_nl: string | null;
  title_en: string | null;
  summary: string;
  status: string;
  current_stage: string;
  latest_development: string;
  latest_development_date: string;
  procedure_id: string;
  procedure_type: string;
  com_number: string | null;
  celex_number: string | null;
  institutions: string[] | null;
  responsible_committee: string | null;
  rapporteur: string | null;
  rapporteur_group: string | null;
  policy_areas: string[] | null;
  next_deadline: string | null;
  next_deadline_label: string | null;
  linked_document_ids: string[] | null;
  linked_vote_document_ids: string[] | null;
  linked_delegated_act_ids: string[] | null;
  linked_implementing_act_ids: string[] | null;
  official_source_urls: string[] | null;
  created_at: string;
  updated_at: string;
  bm_eu_dossier_identifiers?: BmEuDossierIdentifierRow[] | null;
  bm_eu_dossier_timeline_events?: BmEuDossierTimelineEventRow[] | null;
}

export interface BmEuDossierIdentifierRow {
  id: string;
  dossier_id: string;
  type: string;
  value: string;
}

export interface BmEuDossierTimelineEventRow {
  id: string;
  dossier_id: string;
  event_date: string;
  event_type: string;
  description: string;
  institution: string | null;
  document_id: string | null;
  official_source_url: string | null;
  source_url: string;
  ai_enhanced: boolean;
}

export interface BmDocumentStateRow {
  document_id: string;
  is_read: boolean;
  is_hidden: boolean;
}

export interface BmMonitorFilterRow {
  id: string;
  monitor_id: string;
  filter_type: MonitorFilter["filterType"];
  filter_value: string;
}

export interface BmMonitorRow {
  id: string;
  user_id: string;
  name: string;
  query: string;
  minimum_context_score: number;
  notification_frequency: Monitor["notificationFrequency"];
  notification_channel: Monitor["notificationChannel"];
  notification_email: string | null;
  is_active: boolean;
  last_checked_at: string | null;
  new_match_count: number;
  created_at: string;
  updated_at: string;
  bm_monitor_filters?: BmMonitorFilterRow[] | null;
}

export interface BmListRow {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string;
  document_count?: number;
}

export interface BmListDocumentRow {
  id: string;
  list_id: string;
  document_id: string;
  note: string | null;
  created_at: string;
}

export interface BmNotificationRow {
  id: string;
  user_id: string;
  monitor_id: string | null;
  type: Notification["type"];
  title: string;
  message: string;
  status: Notification["status"];
  sent_at: string | null;
  created_at: string;
}

export interface BmProfileRow {
  id: string;
  full_name: string;
  organisation: string | null;
  email: string | null;
  created_at: string;
}

export interface BmUserFeedbackRow {
  id: string;
  user_id: string;
  document_id: string;
  monitor_id: string | null;
  feedback_type: UserFeedback["feedbackType"];
  comment: string | null;
  created_at: string;
}

export function mapDocumentRow(
  row: BmDocumentRow,
  state?: BmDocumentStateRow,
): Document {
  const monitoringArea = (row.monitoring_area ?? "NL") as MonitoringArea;
  const source = row.source as DocumentSource;
  const rawMetadata = (row.metadata ?? {}) as Record<string, unknown>;
  const sourceUrl =
    source === "tweede_kamer"
      ? resolveTweedeKamerSourceUrl({
          sourceUrl: row.source_url,
          externalId: row.external_id,
          metadata: rawMetadata,
        })
      : source === "ep_open_data" || source === "ep_legislative_observatory"
        ? resolveEpSourceUrl({
            sourceUrl: row.source_url,
            externalId: row.external_id,
            procedureId: row.procedure_id,
            metadata: rawMetadata,
          })
        : row.source_url;

  const metadata: Record<string, unknown> = { ...rawMetadata };
  const isEpSource =
    source === "ep_open_data" || source === "ep_legislative_observatory";
  if (isEpSource) {
    const remappedPdf = resolveEpPdfUrl(
      typeof metadata.pdfUrl === "string" ? metadata.pdfUrl : null,
    );
    if (remappedPdf) {
      metadata.pdfUrl = remappedPdf;
      if (!metadata.contentType) metadata.contentType = "application/pdf";
    } else if (typeof metadata.pdfUrl === "string") {
      // Drop invented/broken EP PDF URLs so the UI does not offer a dead proxy.
      delete metadata.pdfUrl;
      if (metadata.contentType === "application/pdf") {
        delete metadata.contentType;
      }
    }
    // Observatory rows store OEIL in htmlUrl — keep it in sync with remapped sourceUrl.
    if (
      source === "ep_legislative_observatory" &&
      typeof metadata.htmlUrl === "string"
    ) {
      metadata.htmlUrl = sourceUrl;
    }
    if (typeof metadata.epProcedureId === "string") {
      metadata.epProcedureId = formatEpProcedureId(
        metadata.epProcedureId,
        typeof metadata.processType === "string" ? metadata.processType : null,
      );
    }
  }

  const procedureId =
    isEpSource && row.procedure_id
      ? formatEpProcedureId(
          row.procedure_id,
          typeof metadata.processType === "string" ? metadata.processType : null,
        )
      : (row.procedure_id ?? null);

  return {
    id: row.id,
    externalId: row.external_id,
    source,
    title: row.title,
    documentType: row.document_type as DocumentType | EuDocumentType,
    publishedAt: row.published_at,
    modifiedAt: row.modified_at,
    organisation: row.organisation as Organisation | EuropeanInstitution,
    author: row.author,
    summary: row.summary,
    bodyText: row.body_text,
    sourceUrl,
    topics: (row.bm_document_topics ?? []).map(
      (t) => t.topic as Topic | EuPolicyArea,
    ),
    politicalParty: row.political_party,
    politician: row.politician,
    committee: row.committee,
    metadata: metadata as Document["metadata"],
    createdAt: row.created_at,
    isRead: state?.is_read ?? false,
    isHidden: state?.is_hidden ?? false,
    monitoringArea,
    titleNl: row.title_nl ?? null,
    titleEn: row.title_en ?? null,
    procedureId,
    comNumber: row.com_number ?? null,
    celexNumber: row.celex_number ?? null,
    swdNumber: row.swd_number ?? null,
    cellarUuid: row.cellar_uuid ?? null,
    epDocumentNumber: row.ep_document_number ?? null,
    councilDocumentNumber: row.council_document_number ?? null,
    actId: row.act_id ?? null,
    dossierId: row.dossier_id ?? null,
    legislativeStage: (row.legislative_stage as LegislativeStage | undefined) ?? undefined,
    procedureType: (row.procedure_type as ProcedureType | undefined) ?? undefined,
    accessStatus: (row.access_status as AccessStatus | undefined) ?? undefined,
    euStatus: (row.eu_status as EuStatus | undefined) ?? undefined,
    rapporteur: row.rapporteur ?? null,
    politicalGroup: row.political_group ?? null,
    voteType:
      (row.vote_type as Document["voteType"] | undefined) ?? null,
    consultationDeadline: row.consultation_deadline ?? null,
  };
}

export function documentToRow(doc: Document): Omit<
  BmDocumentRow,
  "bm_document_topics"
> {
  return {
    id: doc.id,
    external_id: doc.externalId,
    source: doc.source,
    title: doc.title,
    document_type: doc.documentType,
    published_at: doc.publishedAt,
    modified_at: doc.modifiedAt,
    organisation: doc.organisation,
    author: doc.author,
    summary: doc.summary,
    body_text: doc.bodyText,
    source_url: doc.sourceUrl,
    political_party: doc.politicalParty,
    politician: doc.politician,
    committee: doc.committee,
    metadata: doc.metadata,
    created_at: doc.createdAt,
    monitoring_area: doc.monitoringArea ?? "NL",
    title_nl: doc.titleNl ?? null,
    title_en: doc.titleEn ?? null,
    procedure_id: doc.procedureId ?? null,
    com_number: doc.comNumber ?? null,
    celex_number: doc.celexNumber ?? null,
    swd_number: doc.swdNumber ?? null,
    cellar_uuid: doc.cellarUuid ?? null,
    ep_document_number: doc.epDocumentNumber ?? null,
    council_document_number: doc.councilDocumentNumber ?? null,
    act_id: doc.actId ?? null,
    dossier_id: doc.dossierId ?? null,
    legislative_stage: doc.legislativeStage ?? null,
    procedure_type: doc.procedureType ?? null,
    access_status: doc.accessStatus ?? null,
    eu_status: doc.euStatus ?? null,
    rapporteur: doc.rapporteur ?? null,
    political_group: doc.politicalGroup ?? null,
    vote_type: doc.voteType ?? null,
    consultation_deadline: doc.consultationDeadline ?? null,
  };
}

/** Stable upsert key for EU dossiers (procedure / COM / CELEX / client id). */
export function dossierExternalKey(dossier: LegislativeDossier): string {
  const procedure = dossier.procedureId?.trim();
  if (procedure && procedure !== "onbekend") return `procedure:${procedure}`;
  const com = dossier.comNumber?.trim();
  if (com) return `com:${com}`;
  const celex = dossier.celexNumber?.trim();
  if (celex) return `celex:${celex}`;
  return `client:${dossier.id}`;
}

export function dossierToRow(
  dossier: LegislativeDossier,
): Omit<
  BmEuDossierRow,
  "bm_eu_dossier_identifiers" | "bm_eu_dossier_timeline_events"
> {
  return {
    id: dossier.id,
    external_key: dossierExternalKey(dossier),
    title: dossier.title,
    title_nl: dossier.titleNl,
    title_en: dossier.titleEn,
    summary: dossier.summary,
    status: dossier.status,
    current_stage: dossier.currentStage,
    latest_development: dossier.latestDevelopment,
    latest_development_date: dossier.latestDevelopmentDate,
    procedure_id: dossier.procedureId,
    procedure_type: dossier.procedureType,
    com_number: dossier.comNumber,
    celex_number: dossier.celexNumber,
    institutions: dossier.institutions,
    responsible_committee: dossier.responsibleCommittee,
    rapporteur: dossier.rapporteur,
    rapporteur_group: dossier.rapporteurGroup,
    policy_areas: dossier.policyAreas,
    next_deadline: dossier.nextDeadline,
    next_deadline_label: dossier.nextDeadlineLabel,
    linked_document_ids: dossier.linkedDocumentIds,
    linked_vote_document_ids: dossier.linkedVoteDocumentIds,
    linked_delegated_act_ids: dossier.linkedDelegatedActIds,
    linked_implementing_act_ids: dossier.linkedImplementingActIds,
    official_source_urls: dossier.officialSourceUrls,
    created_at: dossier.createdAt,
    updated_at: dossier.updatedAt,
  };
}

export function mapDossierRow(row: BmEuDossierRow): LegislativeDossier {
  const identifiers: DossierIdentifier[] = (
    row.bm_eu_dossier_identifiers ?? []
  ).map((ident) => ({
    id: ident.id,
    dossierId: row.id,
    type: ident.type as DossierIdentifier["type"],
    value: ident.value,
  }));

  const timeline: DossierTimelineEvent[] = (
    row.bm_eu_dossier_timeline_events ?? []
  )
    .map((event) => ({
      id: event.id,
      dossierId: row.id,
      date: event.event_date,
      eventType: event.event_type,
      description: event.description,
      institution: event.institution as EuropeanInstitution | null,
      documentId: event.document_id,
      officialSourceUrl: event.official_source_url ?? undefined,
      sourceUrl: event.source_url,
      aiEnhanced: event.ai_enhanced,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    id: row.id,
    title: row.title,
    titleNl: row.title_nl,
    titleEn: row.title_en,
    summary: row.summary,
    status: row.status as EuStatus,
    currentStage: row.current_stage as LegislativeStage,
    latestDevelopment: row.latest_development,
    latestDevelopmentDate: row.latest_development_date,
    procedureId: row.procedure_id,
    procedureType: row.procedure_type as ProcedureType,
    comNumber: row.com_number,
    celexNumber: row.celex_number,
    institutions: (row.institutions ?? []) as EuropeanInstitution[],
    responsibleCommittee: row.responsible_committee as EpCommittee | null,
    rapporteur: row.rapporteur,
    rapporteurGroup: row.rapporteur_group,
    policyAreas: (row.policy_areas ?? []) as EuPolicyArea[],
    nextDeadline: row.next_deadline,
    nextDeadlineLabel: row.next_deadline_label,
    linkedDocumentIds: row.linked_document_ids ?? [],
    linkedVoteDocumentIds: row.linked_vote_document_ids ?? [],
    linkedDelegatedActIds: row.linked_delegated_act_ids ?? [],
    linkedImplementingActIds: row.linked_implementing_act_ids ?? [],
    identifiers,
    timeline,
    officialSourceUrls: row.official_source_urls ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapMonitorRow(row: BmMonitorRow): Monitor {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    query: row.query,
    minimumContextScore: row.minimum_context_score,
    notificationFrequency: row.notification_frequency,
    notificationChannel: row.notification_channel,
    notificationEmail: row.notification_email,
    isActive: row.is_active,
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    filters: (row.bm_monitor_filters ?? []).map((f) => ({
      id: f.id,
      monitorId: f.monitor_id,
      filterType: f.filter_type,
      filterValue: f.filter_value,
    })),
    newMatchCount: row.new_match_count,
  };
}

export function mapListRow(row: BmListRow): SavedList {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    documentCount: row.document_count ?? 0,
  };
}

export function mapListDocumentRow(row: BmListDocumentRow): ListDocument {
  return {
    id: row.id,
    listId: row.list_id,
    documentId: row.document_id,
    note: row.note,
    createdAt: row.created_at,
  };
}

export function mapNotificationRow(row: BmNotificationRow): Notification {
  return {
    id: row.id,
    userId: row.user_id,
    monitorId: row.monitor_id,
    type: row.type,
    title: row.title,
    message: row.message,
    status: row.status,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

export function mapProfileRow(
  row: BmProfileRow | null,
  fallbackEmail: string,
  fallbackId: string,
): UserProfile {
  return {
    id: row?.id ?? fallbackId,
    fullName: row?.full_name || fallbackEmail.split("@")[0],
    email: row?.email || fallbackEmail,
    organisation: row?.organisation ?? null,
    createdAt: row?.created_at ?? new Date().toISOString(),
  };
}

export function mapFeedbackRow(row: BmUserFeedbackRow): UserFeedback {
  return {
    id: row.id,
    userId: row.user_id,
    documentId: row.document_id,
    monitorId: row.monitor_id,
    feedbackType: row.feedback_type,
    comment: row.comment,
    createdAt: row.created_at,
  };
}
