export type DocumentType =
  | "Kamerbrief"
  | "Motie"
  | "Amendement"
  | "Schriftelijke vragen"
  | "Antwoord op Kamervragen"
  | "Commissiedebat"
  | "Plenair verslag"
  | "Wetsvoorstel"
  | "Beleidsnota"
  | "Officiële bekendmaking"
  | "Internetconsultatie"
  | "Wetgevingskalender"
  | "Lokale regeling"
  | "Raadsinformatie";

export type Topic =
  | "biodiversiteit"
  | "circulaire economie"
  | "klimaat"
  | "energie"
  | "landbouw"
  | "duurzaam inkopen"
  | "mensenrechten"
  | "arbeidsmarkt"
  | "internationale handel"
  | "ondernemerschap";

export type Organisation =
  | "Algemene Zaken"
  | "Binnenlandse Zaken en Koninkrijksrelaties"
  | "Buitenlandse Zaken"
  | "Defensie"
  | "Economische Zaken"
  | "Financiën"
  | "Infrastructuur en Waterstaat"
  | "Justitie en Veiligheid"
  | "Klimaat en Groene Groei"
  | "Landbouw, Visserij, Voedselzekerheid en Natuur"
  | "Onderwijs, Cultuur en Wetenschap"
  | "Sociale Zaken en Werkgelegenheid"
  | "Volksgezondheid, Welzijn en Sport"
  | "Volkshuisvesting en Ruimtelijke Ordening"
  | "Tweede Kamer"
  | "Eerste Kamer"
  | "Gemeente"
  | "Provincie"
  | "Waterschap";

export type NotificationFrequency =
  | "direct"
  | "daily"
  | "weekly"
  | "none";

export type NotificationChannel = "email" | "in_app" | "both";

export type SortOption =
  | "newest"
  | "oldest"
  | "context_score"
  | "matched_terms";

export type DocumentSource =
  | "tweede_kamer"
  | "eerste_kamer"
  | "officiele_bekendmakingen"
  | "internetconsultatie"
  | "rijksoverheid"
  | "bwb"
  | "wetgevingskalender"
  | "cvdr"
  | "open_raadsinformatie"
  | "demo"
  | EuropeanSource;

export interface Document {
  id: string;
  externalId: string;
  source: DocumentSource;
  title: string;
  documentType: DocumentType | EuDocumentType;
  publishedAt: string;
  modifiedAt: string;
  organisation: Organisation | EuropeanInstitution;
  author: string | null;
  summary: string;
  bodyText: string;
  sourceUrl: string;
  topics: (Topic | EuPolicyArea)[];
  politicalParty: string | null;
  politician: string | null;
  committee: string | null;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
  isRead?: boolean;
  isHidden?: boolean;
  /**
   * Which monitoring area (`NL` or `EU`) this document belongs to. Optional
   * for backward compatibility with existing NL seed/live data written
   * before this field existed — always treat a missing value as `"NL"`
   * (see `getDocumentArea()` in `@/lib/eu/constants`).
   */
  monitoringArea?: MonitoringArea;
  /** Official Dutch title, when different from `title` (EU documents). */
  titleNl?: string | null;
  /** Official English title (EU documents). */
  titleEn?: string | null;
  /** Interinstitutional procedure identifier, e.g. `2023/0210(COD)`. */
  procedureId?: string | null;
  /** European Commission COM-number, e.g. `COM(2023) 425 final`. */
  comNumber?: string | null;
  /** CELEX identifier for EUR-Lex/Cellar documents. */
  celexNumber?: string | null;
  /** Commission Staff Working Document number. */
  swdNumber?: string | null;
  /** Publications Office Cellar UUID. */
  cellarUuid?: string | null;
  /** European Parliament document reference (e.g. `A9-0123/2026`). */
  epDocumentNumber?: string | null;
  /** Council of the EU document reference (e.g. `ST 12345/26`). */
  councilDocumentNumber?: string | null;
  /** Delegated/implementing act identifier, where applicable. */
  actId?: string | null;
  /** Links this document to a `LegislativeDossier.id`, when known. */
  dossierId?: string | null;
  /** Current stage of the EU legislative process for this document. */
  legislativeStage?: LegislativeStage;
  /** EU procedure type (ordinary legislative procedure, etc.). */
  procedureType?: ProcedureType;
  /** Public availability of the document. */
  accessStatus?: AccessStatus;
  /** Lifecycle status for EU documents/consultations. */
  euStatus?: EuStatus;
  /** European Parliament rapporteur, when applicable. */
  rapporteur?: string | null;
  /** European Parliament political group of the rapporteur/vote context. */
  politicalGroup?: string | null;
  /** Vote type, for plenary/committee vote documents. */
  voteType?: "committee" | "plenary" | "roll_call" | null;
  /** Consultation closing date (Have Your Say), ISO date string. */
  consultationDeadline?: string | null;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  organisation: string | null;
  createdAt: string;
}

export interface MonitorFilter {
  id: string;
  monitorId: string;
  filterType:
    | "organisation"
    | "document_type"
    | "topic"
    | "political_party"
    | "politician"
    | "committee"
    | "eu_source"
    | "legislative_stage"
    | "procedure_type"
    | "eu_status";
  filterValue: string;
}

export interface Monitor {
  id: string;
  userId: string;
  name: string;
  query: string;
  minimumContextScore: number;
  notificationFrequency: NotificationFrequency;
  notificationChannel: NotificationChannel;
  notificationEmail: string | null;
  isActive: boolean;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
  filters: MonitorFilter[];
  newMatchCount: number;
  /** Required going forward; missing values (legacy NL data) mean `"NL"`. */
  monitoringArea?: MonitoringArea;
  /** Which EU-specific lifecycle events should trigger a notification. */
  notificationEventTypes?: EuNotificationEvent[];
}

export interface MonitorMatch {
  id: string;
  monitorId: string;
  documentId: string;
  contextScore: number;
  matchedTerms: string[];
  explanation: string;
  isNew: boolean;
  isRead: boolean;
  createdAt: string;
}

export interface SavedList {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  createdAt: string;
  documentCount: number;
}

export interface ListDocument {
  id: string;
  listId: string;
  documentId: string;
  note: string | null;
  createdAt: string;
}

export interface ListShare {
  id: string;
  listId: string;
  token: string;
  createdAt: string;
  createdBy: string;
  sharedWithEmail: string | null;
}

export interface Notification {
  id: string;
  userId: string;
  monitorId: string | null;
  type: "monitor_match" | "system" | "share";
  title: string;
  message: string;
  status: "unread" | "read" | "sent";
  sentAt: string | null;
  createdAt: string;
}

export interface UserFeedback {
  id: string;
  userId: string;
  documentId: string;
  monitorId: string | null;
  feedbackType: "relevant" | "not_relevant" | "partially_relevant";
  comment: string | null;
  createdAt: string;
}

/** One AND-segment of a query: alternatives inside a group are OR'd together. */
export interface QueryGroup {
  phrases: string[];
  terms: string[];
  wildcards: string[];
}

export interface ParsedQuery {
  /** AND-separated groups; a document must match every group. */
  groups: QueryGroup[];
  negatives: string[];
  raw: string;
  /** Back-compat flattened view across all groups (OR semantics only). */
  phrases: string[];
  terms: string[];
  wildcards: string[];
}

export interface SearchFilters {
  dateFrom: string;
  dateTo: string;
  organisations: (Organisation | EuropeanInstitution)[];
  documentTypes: (DocumentType | EuDocumentType)[];
  topics: (Topic | EuPolicyArea)[];
  politicalParties: string[];
  politicians: string[];
  committees: string[];
  minimumContextScore: number;
  /** EU-only: restricts results to specific EU source registers. */
  euSources?: EuropeanSource[];
  /** EU-only: restricts results to specific legislative stages. */
  legislativeStages?: LegislativeStage[];
  /** EU-only: restricts results to specific procedure types. */
  procedureTypes?: ProcedureType[];
  /** EU-only: restricts results to specific lifecycle statuses. */
  euStatuses?: EuStatus[];
}

export interface SearchResult {
  document: Document;
  contextScore: number;
  matchedTerms: string[];
  explanation: string;
  snippet: string;
  highlightedSnippet: string;
}

export interface SearchResponse {
  results: SearchResult[];
  visibleCount: number;
  totalCount: number;
  totalUnfiltered: number;
  /** Total FTS hits in the archive index (before client context-score filter). */
  ftsTotal?: number | null;
  /** Whether more FTS pages exist beyond the current fetch window. */
  hasMoreInIndex?: boolean;
  searchMode?: "fts_archive" | "client_cache" | "fts_legacy";
  groups: Array<{
    dateKey: string;
    label: string;
    results: SearchResult[];
  }>;
  facetCounts: {
    documentTypes: Record<string, number>;
    organisations: Record<string, number>;
    topics: Record<string, number>;
  };
}

export interface AnalysisData {
  publicationsPerWeek: Array<{ week: string; count: number }>;
  byOrganisation: Array<{ name: string; count: number }>;
  byDocumentType: Array<{ name: string; count: number }>;
  topTerms: Array<{ term: string; count: number }>;
  averageContextScore: number;
  newDocumentsPerMonitor: Array<{ name: string; count: number }>;
  trendPercent: number;
}

export type EuSourceReliability = "high" | "medium" | "partial" | "low";

export interface SourceSyncStatus {
  id: DocumentSource;
  name: string;
  status: "idle" | "syncing" | "ok" | "error" | "disabled" | "not_connected";
  lastSyncedAt: string | null;
  documentCount: number;
  errorMessage: string | null;
  enabled: boolean;
  monitoringArea?: MonitoringArea;
  /** Human-readable note on what's needed to connect this source live. */
  connectionNote?: string | null;
  /** Suggested sync frequency in minutes (configurable, not hardcoded logic). */
  syncFrequencyMinutes?: number;
  /** Machine-readable access channel (API, SPARQL, RSS, proxy). */
  accessMethod?: string | null;
  /** Qualitative reliability for admin UI (EU sources). */
  reliability?: EuSourceReliability | null;
}

/**
 * NL-only sub-scope filter (national / EU-impact / provincial). Distinct
 * from the top-level `MonitoringArea` (`"NL" | "EU"`) that switches the
 * entire application between the Dutch and European monitoring environments.
 */
export interface RegionalScope {
  id: string;
  name: string;
  description: string;
}

export type VoteSide = "for" | "against" | "abstain";

export interface VoteParty {
  party: string;
  seats: number;
  side: VoteSide;
}

export type VotingStatus =
  | "aangenomen"
  | "verworpen"
  | "in_behandeling"
  | "onbekend";

export interface VotingEvent {
  date: string;
  label: string;
  href?: string;
}

export interface VotingResult {
  status: VotingStatus;
  submittedAt?: string;
  votedAt?: string;
  forCount: number;
  againstCount: number;
  abstainCount: number;
  parties: VoteParty[];
  source: "live" | "demo";
  events?: VotingEvent[];
}

// ============================================================================
// European Union monitoring
// ============================================================================

/** Top-level monitoring environment: Dutch or European Union. */
export type MonitoringArea = "NL" | "EU";

/** Alias used where "jurisdiction" reads more naturally (dossiers, docs). */
export type Jurisdiction = MonitoringArea;

export type EuropeanInstitution =
  | "Europese Commissie"
  | "Europees Parlement"
  | "Raad van de Europese Unie"
  | "Europese Raad"
  | "Publications Office"
  | "Europees Economisch en Sociaal Comité"
  | "Europees Comité van de Regio's"
  | "Europese Centrale Bank"
  | "Europese agentschappen";

export type EuropeanSource =
  | "commission_work_programme"
  | "have_your_say"
  | "eur_lex"
  | "cellar"
  | "ep_legislative_observatory"
  | "ep_open_data"
  | "council_register"
  | "delegated_acts_register"
  | "comitology_register"
  | "official_journal";

/** Stored in English internally; UI always shows the Dutch label. */
export type EuDocumentType =
  | "cwp_initiative"
  | "call_for_evidence"
  | "public_consultation"
  | "impact_assessment"
  | "commission_proposal"
  | "com_document"
  | "staff_working_document"
  | "draft_report"
  | "committee_report"
  | "opinion"
  | "amendment"
  | "legislative_resolution"
  | "plenary_vote"
  | "roll_call_vote"
  | "written_question"
  | "oral_question"
  | "council_document"
  | "presidency_compromise"
  | "general_approach"
  | "provisional_agreement"
  | "delegated_act"
  | "implementing_act"
  | "comitology_document"
  | "official_journal_publication"
  | "corrigendum"
  | "consolidated_text";

export type LegislativeStage =
  | "preparatory"
  | "consultation"
  | "commission_proposal"
  | "european_parliament"
  | "council"
  | "trilogue"
  | "provisional_agreement"
  | "formal_adoption"
  | "publication"
  | "entry_into_force"
  | "delegated_acts"
  | "implementing_acts";

export type ProcedureType =
  | "ordinary_legislative_procedure"
  | "consultation_procedure"
  | "consent_procedure"
  | "non_legislative_procedure"
  | "budgetary_procedure"
  | "delegated_act"
  | "implementing_act";

export type EuStatus =
  | "announced"
  | "consultation_open"
  | "consultation_closed"
  | "draft"
  | "in_progress"
  | "amendments_published"
  | "vote_scheduled"
  | "position_adopted"
  | "political_agreement"
  | "formally_adopted"
  | "published"
  | "in_force"
  | "withdrawn"
  | "replaced"
  | "blocked"
  | "metadata_only";

/** Public availability of an EU document. */
export type AccessStatus = "public" | "limited" | "restricted" | "metadata_only";

export type EuPolicyArea =
  | "interne markt"
  | "milieu"
  | "klimaat"
  | "energie"
  | "landbouw"
  | "voedsel"
  | "transport"
  | "digitale economie"
  | "kunstmatige intelligentie"
  | "financiële markten"
  | "internationale handel"
  | "ondernemerschap"
  | "circulaire economie"
  | "biodiversiteit"
  | "mensenrechten"
  | "arbeidsvoorwaarden"
  | "ketenverantwoordelijkheid"
  | "duurzame financiering"
  | "consumentenzaken"
  | "productregelgeving";

/** European Parliament committee abbreviation (full name in constants). */
export type EpCommittee =
  | "ENVI"
  | "IMCO"
  | "ITRE"
  | "AGRI"
  | "TRAN"
  | "ECON"
  | "EMPL"
  | "JURI"
  | "INTA"
  | "LIBE";

export type CouncilFormation =
  | "Algemene Zaken"
  | "Buitenlandse Zaken"
  | "Economische en Financiële Zaken (Ecofin)"
  | "Landbouw en Visserij"
  | "Concurrentievermogen"
  | "Vervoer, Telecommunicatie en Energie"
  | "Milieu"
  | "Werkgelegenheid, Sociaal Beleid, Gezondheid en Consumentenzaken (EPSCO)"
  | "Justitie en Binnenlandse Zaken (JBZ)";

export type EuNotificationEvent =
  | "nieuw_initiatief"
  | "nieuwe_consultatie"
  | "consultatiedeadline_nadert"
  | "nieuw_commissievoorstel"
  | "nieuw_document"
  | "nieuwe_amendementen"
  | "nieuwe_commissiestemming"
  | "nieuwe_plenaire_stemming"
  | "nieuwe_raadspositie"
  | "nieuw_compromisvoorstel"
  | "start_triloog"
  | "voorlopig_akkoord"
  | "formele_goedkeuring"
  | "publicatie_publicatieblad"
  | "nieuwe_delegated_act"
  | "nieuwe_implementing_act"
  | "belangrijke_statuswijziging";

/** One officially-sourced identifier attached to a dossier. */
export interface DossierIdentifier {
  id: string;
  dossierId: string;
  type:
    | "procedure_id"
    | "celex"
    | "com_number"
    | "swd_number"
    | "cellar_uuid"
    | "ep_document_number"
    | "council_document_number"
    | "delegated_act_id"
    | "comitology_id"
    | "official_journal_reference";
  value: string;
}

/** One chronological event in a dossier's legislative timeline. */
export interface DossierTimelineEvent {
  id: string;
  dossierId: string;
  date: string;
  eventType: LegislativeStage | EuStatus | string;
  description: string;
  institution: EuropeanInstitution | null;
  documentId?: string | null;
  /** Official source URL (required for grounded timeline events). */
  officialSourceUrl?: string;
  sourceUrl: string;
  /** True when description/eventType were AI-classified from linked documents. */
  aiEnhanced?: boolean;
}

/** A single confidence-scored link between a document and a dossier. */
export interface DossierDocumentLink {
  id: string;
  dossierId: string;
  documentId: string;
  confidence: number;
  matchedBy: "procedure_id" | "celex" | "com_number" | "keyword" | "manual";
  reviewed: boolean;
}

/** A full European legislative file, tracked across its lifecycle. */
export interface LegislativeDossier {
  id: string;
  title: string;
  titleNl: string | null;
  titleEn: string | null;
  summary: string;
  status: EuStatus;
  currentStage: LegislativeStage;
  latestDevelopment: string;
  latestDevelopmentDate: string;
  procedureId: string;
  procedureType: ProcedureType;
  comNumber: string | null;
  celexNumber: string | null;
  institutions: EuropeanInstitution[];
  responsibleCommittee: EpCommittee | null;
  rapporteur: string | null;
  rapporteurGroup: string | null;
  policyAreas: EuPolicyArea[];
  nextDeadline: string | null;
  nextDeadlineLabel: string | null;
  linkedDocumentIds: string[];
  linkedVoteDocumentIds: string[];
  linkedDelegatedActIds: string[];
  linkedImplementingActIds: string[];
  identifiers: DossierIdentifier[];
  timeline: DossierTimelineEvent[];
  officialSourceUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EuSearchFilters extends SearchFilters {
  institutions: EuropeanInstitution[];
  euSources: EuropeanSource[];
  legislativeStages: LegislativeStage[];
  procedureTypes: ProcedureType[];
  euStatuses: EuStatus[];
  policyAreas: EuPolicyArea[];
  committees: string[];
  rapporteurs: string[];
}

export interface EuAnalysisData {
  newDocumentsPerWeek: Array<{ week: string; count: number }>;
  newDossiersPerWeek: Array<{ week: string; count: number }>;
  byInstitution: Array<{ name: string; count: number }>;
  bySource: Array<{ name: string; count: number }>;
  byDocumentType: Array<{ name: string; count: number }>;
  byLegislativeStage: Array<{ name: string; count: number }>;
  byPolicyArea: Array<{ name: string; count: number }>;
  openConsultationDeadlines: Array<{
    dossierId: string;
    title: string;
    deadline: string;
  }>;
  scheduledVotes: Array<{
    dossierId: string;
    title: string;
    date: string;
    label: string;
  }>;
  averageContextScore: number;
  newDocumentsPerMonitor: Array<{ name: string; count: number }>;
  mostActiveDossiers: Array<{ dossierId: string; title: string; eventCount: number }>;
  trendPercent: number;
}
