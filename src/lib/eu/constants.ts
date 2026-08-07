import type {
  AccessStatus,
  CouncilFormation,
  Document,
  EpCommittee,
  EuDocumentType,
  EuNotificationEvent,
  EuPolicyArea,
  EuStatus,
  EuropeanInstitution,
  EuropeanSource,
  LegislativeStage,
  MonitoringArea,
  Monitor,
  ProcedureType,
} from "@/lib/types";

export const APP_NAME_EU = "Europese monitoring";
export const EU_TAGLINE = "Monitor Europese wetgeving en beleidsdossiers";

/** Any document/monitor written before this field existed is implicitly NL. */
export function getDocumentArea(document: Document): MonitoringArea {
  return document.monitoringArea ?? "NL";
}

export function getMonitorArea(monitor: Monitor): MonitoringArea {
  return monitor.monitoringArea ?? "NL";
}

export const EU_DEMO_BANNER =
  "Demonstratiedata – nog niet gekoppeld aan live Europese bronnen";

export const EU_EMPTY_BANNER =
  "Nog geen Europese documenten — klik op ‘Synchroniseer EU-bronnen nu’ op deze pagina of ga naar Databronnen (tab EU)";

export const EUROPEAN_INSTITUTIONS: EuropeanInstitution[] = [
  "Europese Commissie",
  "Europees Parlement",
  "Raad van de Europese Unie",
  "Europese Raad",
  "Publications Office",
  "Europees Economisch en Sociaal Comité",
  "Europees Comité van de Regio's",
  "Europese Centrale Bank",
  "Europese agentschappen",
];

export const EUROPEAN_SOURCES: EuropeanSource[] = [
  "commission_work_programme",
  "have_your_say",
  "eur_lex",
  "cellar",
  "ep_legislative_observatory",
  "ep_open_data",
  "council_register",
  "delegated_acts_register",
  "comitology_register",
  "official_journal",
];

export const EU_SOURCE_LABELS: Record<EuropeanSource, string> = {
  commission_work_programme: "Commission Work Programme",
  have_your_say: "Have Your Say",
  eur_lex: "EUR-Lex",
  cellar: "Cellar (Publications Office)",
  ep_legislative_observatory: "EP Legislative Observatory",
  ep_open_data: "European Parliament (documenten + parlementaire vragen)",
  council_register: "Public Register of Council Documents",
  delegated_acts_register: "Interinstitutional Register of Delegated Acts",
  comitology_register: "Comitology Register",
  official_journal: "Publicatieblad van de EU",
};

export const EU_SOURCE_URLS: Record<EuropeanSource, string> = {
  commission_work_programme:
    "https://commission.europa.eu/strategy-and-policy/strategic-planning/commission-work-programme_en",
  have_your_say: "https://ec.europa.eu/info/law/better-regulation/have-your-say_en",
  eur_lex: "https://eur-lex.europa.eu/",
  cellar: "https://op.europa.eu/en/web/cellar",
  ep_legislative_observatory: "https://oeil.secure.europarl.europa.eu/",
  ep_open_data: "https://data.europarl.europa.eu/",
  council_register: "https://www.consilium.europa.eu/register/",
  delegated_acts_register: "https://webgate.ec.europa.eu/regdel/",
  comitology_register: "https://comitology-register.ec.europa.eu/",
  official_journal: "https://eur-lex.europa.eu/oj/direct-access.html",
};

/** What's needed before each source can be connected live (admin UI). */
export const EU_SOURCE_CONNECTION_NOTES: Record<EuropeanSource, string | null> = {
  commission_work_programme:
    "Live: Cellar SPARQL (COM/ANN met ‘work programme’ in titel). Geen aparte CWP bulk-API.",
  have_your_say:
    "Live: Better Regulation Portal API. ACTIVE + CLOSED binnen sync-window (~2 jaar).",
  eur_lex:
    "Live: Cellar SPARQL — Commissievoorstellen (PROP/COM/SWD). Default ~2 jaar; historisch via EU_HISTORY_YEARS.",
  cellar:
    "Live: Cellar SPARQL — bredere set werktypen. Zelfde endpoint als EUR-Lex.",
  ep_legislative_observatory:
    "Live: EP Open Data /procedures (jaarfilter). Geen OEIL bulk-RSS.",
  ep_open_data:
    "Live: EP Open Data v2 (commissie-, plenum-, aangenomen teksten + written/oral questions). Jaarfilter verplicht.",
  council_register:
    "Proxy (partial): Cellar NOTE — niet het officiële Raad-register. Geen volledige primaire coverage.",
  delegated_acts_register:
    "Live: Cellar SPARQL (REG_DEL / DIR_DEL / DEC_DEL). Regdel-portal zonder publieke bulk-REST.",
  comitology_register:
    "Proxy (partial): Cellar REG_IMPL/DEC_IMPL/DIR_IMPL — niet het Comitology-portaal. Geen volledige primaire coverage.",
  official_journal:
    "Live: Cellar SPARQL — Publicatieblad. SIG-only zonder CELEX/titel wordt afgewezen.",
};

export const EU_DOCUMENT_TYPES: EuDocumentType[] = [
  "cwp_initiative",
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
  "written_question",
  "oral_question",
  "council_document",
  "presidency_compromise",
  "general_approach",
  "provisional_agreement",
  "delegated_act",
  "implementing_act",
  "comitology_document",
  "official_journal_publication",
  "corrigendum",
  "consolidated_text",
];

export const EU_DOCUMENT_TYPE_LABELS: Record<EuDocumentType, string> = {
  cwp_initiative: "Commission Work Programme-initiatief",
  call_for_evidence: "Call for evidence",
  public_consultation: "Openbare consultatie",
  impact_assessment: "Impact assessment",
  commission_proposal: "Commissievoorstel",
  com_document: "COM-document",
  staff_working_document: "Staff Working Document",
  draft_report: "Draft report",
  committee_report: "Committee report",
  opinion: "Opinion",
  amendment: "Amendment",
  legislative_resolution: "Legislative resolution",
  plenary_vote: "Plenary vote",
  roll_call_vote: "Roll-call vote",
  written_question: "Schriftelijke vraag (EP)",
  oral_question: "Mondelinge vraag (EP)",
  council_document: "Council document",
  presidency_compromise: "Presidency compromise",
  general_approach: "General approach",
  provisional_agreement: "Provisional agreement",
  delegated_act: "Delegated act",
  implementing_act: "Implementing act",
  comitology_document: "Comitology document",
  official_journal_publication: "Publicatieblad-publicatie",
  corrigendum: "Corrigendum",
  consolidated_text: "Geconsolideerde tekst",
};

export const LEGISLATIVE_STAGES: LegislativeStage[] = [
  "preparatory",
  "consultation",
  "commission_proposal",
  "european_parliament",
  "council",
  "trilogue",
  "provisional_agreement",
  "formal_adoption",
  "publication",
  "entry_into_force",
  "delegated_acts",
  "implementing_acts",
];

export const LEGISLATIVE_STAGE_LABELS: Record<LegislativeStage, string> = {
  preparatory: "Voorbereidende fase",
  consultation: "Consultatiefase",
  commission_proposal: "Commissievoorstel",
  european_parliament: "Behandeling Europees Parlement",
  council: "Behandeling Raad",
  trilogue: "Triloog",
  provisional_agreement: "Voorlopig akkoord",
  formal_adoption: "Formele goedkeuring",
  publication: "Publicatie",
  entry_into_force: "Inwerkingtreding",
  delegated_acts: "Delegated acts",
  implementing_acts: "Implementing acts",
};

export const PROCEDURE_TYPES: ProcedureType[] = [
  "ordinary_legislative_procedure",
  "consultation_procedure",
  "consent_procedure",
  "non_legislative_procedure",
  "budgetary_procedure",
  "delegated_act",
  "implementing_act",
];

export const PROCEDURE_TYPE_LABELS: Record<ProcedureType, string> = {
  ordinary_legislative_procedure: "Gewone wetgevingsprocedure",
  consultation_procedure: "Raadplegingsprocedure",
  consent_procedure: "Goedkeuringsprocedure",
  non_legislative_procedure: "Niet-wetgevingsprocedure",
  budgetary_procedure: "Begrotingsprocedure",
  delegated_act: "Delegated act",
  implementing_act: "Implementing act",
};

export const EU_STATUSES: EuStatus[] = [
  "announced",
  "consultation_open",
  "consultation_closed",
  "draft",
  "in_progress",
  "amendments_published",
  "vote_scheduled",
  "position_adopted",
  "political_agreement",
  "formally_adopted",
  "published",
  "in_force",
  "withdrawn",
  "replaced",
  "blocked",
  "metadata_only",
];

export const EU_STATUS_LABELS: Record<EuStatus, string> = {
  announced: "Aangekondigd",
  consultation_open: "Consultatie open",
  consultation_closed: "Consultatie gesloten",
  draft: "Concept",
  in_progress: "In behandeling",
  amendments_published: "Amendementen gepubliceerd",
  vote_scheduled: "Stemming gepland",
  position_adopted: "Positie aangenomen",
  political_agreement: "Politiek akkoord",
  formally_adopted: "Formeel aangenomen",
  published: "Gepubliceerd",
  in_force: "In werking",
  withdrawn: "Ingetrokken",
  replaced: "Vervangen",
  blocked: "Geblokkeerd",
  metadata_only: "Alleen metadata beschikbaar",
};

export const ACCESS_STATUS_LABELS: Record<AccessStatus, string> = {
  public: "Openbaar",
  limited: "Beperkt",
  restricted: "Vertrouwelijk",
  metadata_only: "Alleen metadata",
};

export const EU_POLICY_AREAS: EuPolicyArea[] = [
  "interne markt",
  "milieu",
  "klimaat",
  "energie",
  "landbouw",
  "voedsel",
  "transport",
  "digitale economie",
  "kunstmatige intelligentie",
  "financiële markten",
  "internationale handel",
  "ondernemerschap",
  "circulaire economie",
  "biodiversiteit",
  "mensenrechten",
  "arbeidsvoorwaarden",
  "ketenverantwoordelijkheid",
  "duurzame financiering",
  "consumentenzaken",
  "productregelgeving",
];

export const EP_COMMITTEES: EpCommittee[] = [
  "ENVI",
  "IMCO",
  "ITRE",
  "AGRI",
  "TRAN",
  "ECON",
  "EMPL",
  "JURI",
  "INTA",
  "LIBE",
];

export const EP_COMMITTEE_NAMES: Record<EpCommittee, string> = {
  ENVI: "Milieubeheer, Volksgezondheid en Voedselveiligheid",
  IMCO: "Interne Markt en Consumentenbescherming",
  ITRE: "Industrie, Onderzoek en Energie",
  AGRI: "Landbouw en Plattelandsontwikkeling",
  TRAN: "Vervoer en Toerisme",
  ECON: "Economische en Monetaire Zaken",
  EMPL: "Werkgelegenheid en Sociale Zaken",
  JURI: "Juridische Zaken",
  INTA: "Internationale Handel",
  LIBE: "Burgerlijke Vrijheden, Justitie en Binnenlandse Zaken",
};

export const COUNCIL_FORMATIONS: CouncilFormation[] = [
  "Algemene Zaken",
  "Buitenlandse Zaken",
  "Economische en Financiële Zaken (Ecofin)",
  "Landbouw en Visserij",
  "Concurrentievermogen",
  "Vervoer, Telecommunicatie en Energie",
  "Milieu",
  "Werkgelegenheid, Sociaal Beleid, Gezondheid en Consumentenzaken (EPSCO)",
  "Justitie en Binnenlandse Zaken (JBZ)",
];

export const EU_NOTIFICATION_EVENTS: EuNotificationEvent[] = [
  "nieuw_initiatief",
  "nieuwe_consultatie",
  "consultatiedeadline_nadert",
  "nieuw_commissievoorstel",
  "nieuw_document",
  "nieuwe_amendementen",
  "nieuwe_commissiestemming",
  "nieuwe_plenaire_stemming",
  "nieuwe_raadspositie",
  "nieuw_compromisvoorstel",
  "start_triloog",
  "voorlopig_akkoord",
  "formele_goedkeuring",
  "publicatie_publicatieblad",
  "nieuwe_delegated_act",
  "nieuwe_implementing_act",
  "belangrijke_statuswijziging",
];

export const EU_NOTIFICATION_EVENT_LABELS: Record<EuNotificationEvent, string> = {
  nieuw_initiatief: "Nieuw initiatief",
  nieuwe_consultatie: "Nieuwe consultatie",
  consultatiedeadline_nadert: "Naderende consultatiedeadline",
  nieuw_commissievoorstel: "Nieuw Commissievoorstel",
  nieuw_document: "Nieuw document",
  nieuwe_amendementen: "Nieuwe amendementen",
  nieuwe_commissiestemming: "Nieuwe commissiestemming",
  nieuwe_plenaire_stemming: "Nieuwe plenaire stemming",
  nieuwe_raadspositie: "Nieuwe Raadspositie",
  nieuw_compromisvoorstel: "Nieuw compromisvoorstel",
  start_triloog: "Start van triloog",
  voorlopig_akkoord: "Voorlopig akkoord",
  formele_goedkeuring: "Formele goedkeuring",
  publicatie_publicatieblad: "Publicatie in het Publicatieblad",
  nieuwe_delegated_act: "Nieuwe delegated act",
  nieuwe_implementing_act: "Nieuwe implementing act",
  belangrijke_statuswijziging: "Belangrijke statuswijziging",
};

export const EU_DEFAULT_QUERY =
  'duurzaamheidsrapportage | "due diligence" | ketenverantwoordelijkheid | CSDDD | CSRD | ontbossing';

/** Rolling ~2-year window — matches EU sync lookback so the UI does not hide the corpus. */
function euIsoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function euIsoDateToday(): string {
  return new Date().toISOString().slice(0, 10);
}

export const EU_DEFAULT_DATE_FROM = euIsoDateDaysAgo(730);
export const EU_DEFAULT_DATE_TO = euIsoDateToday();
/** Aligned with NL: a single title/summary/body term match should pass. */
export const EU_DEFAULT_CONTEXT_SCORE = 15;
