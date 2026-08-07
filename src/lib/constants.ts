import type {
  DocumentSource,
  DocumentType,
  Organisation,
  RegionalScope,
  Topic,
} from "@/lib/types";

export const APP_NAME = "Beleidsmonitor";
export const APP_TAGLINE = "Monitor Nederlandse politiek en beleid";

export const DEFAULT_QUERY =
  'Biobased | "agrarisch natuurbeheer" | "biodiversiteitsherstel" | "Ecologische Hoofdstructuur" | ecosysteemdiensten | agroforestry | natuurherstel | natuurherstel* | "natuur-inclusief" | natuurinclusieve';

/** Rolling last-12-months window so fresh sync docs are never excluded by a stale end date. */
function isoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function isoDateToday(): string {
  return new Date().toISOString().slice(0, 10);
}

export const DEFAULT_DATE_FROM = isoDateDaysAgo(365);
export const DEFAULT_DATE_TO = isoDateToday();
/** Low enough that a single title/summary/body term match still surfaces. */
export const DEFAULT_CONTEXT_SCORE = 15;

export const ORGANISATIONS: Organisation[] = [
  "Tweede Kamer",
  "Eerste Kamer",
  "Algemene Zaken",
  "Binnenlandse Zaken en Koninkrijksrelaties",
  "Buitenlandse Zaken",
  "Defensie",
  "Economische Zaken",
  "Financiën",
  "Infrastructuur en Waterstaat",
  "Justitie en Veiligheid",
  "Klimaat en Groene Groei",
  "Landbouw, Visserij, Voedselzekerheid en Natuur",
  "Onderwijs, Cultuur en Wetenschap",
  "Sociale Zaken en Werkgelegenheid",
  "Volksgezondheid, Welzijn en Sport",
  "Volkshuisvesting en Ruimtelijke Ordening",
  "Gemeente",
  "Provincie",
  "Waterschap",
];

export const DOCUMENT_TYPES: DocumentType[] = [
  "Kamerbrief",
  "Motie",
  "Amendement",
  "Schriftelijke vragen",
  "Antwoord op Kamervragen",
  "Commissiedebat",
  "Plenair verslag",
  "Wetsvoorstel",
  "Beleidsnota",
  "Officiële bekendmaking",
  "Internetconsultatie",
  "Wetgevingskalender",
  "Lokale regeling",
  "Raadsinformatie",
];

/** Human labels + short coverage notes for NL source filters / admin UX. */
export const NL_SOURCE_LABELS: Partial<
  Record<DocumentSource, { label: string; note?: string }>
> = {
  tweede_kamer: { label: "Tweede Kamer Open Data" },
  eerste_kamer: {
    label: "Eerste Kamer (via KOOP)",
    note: "Afgeleid via KOOP SRU (creator = Eerste Kamer); geen eigen open-data-API.",
  },
  officiele_bekendmakingen: { label: "Officiële bekendmakingen (KOOP)" },
  rijksoverheid: {
    label: "Rijksoverheid (via KOOP)",
    note: "Afgeleid via KOOP SRU op ministeriële creators; geen document-RSS.",
  },
  internetconsultatie: {
    label: "Internetconsultatie",
    note: "Alleen open consultaties — geen gesloten historiek of bijlagen.",
  },
  bwb: { label: "Wetten.nl / BWB" },
  wetgevingskalender: {
    label: "Wetgevingskalender",
    note: "KOOP WGK + EUR; metadata over wetgevingsvoortgang.",
  },
  cvdr: {
    label: "CVDR lokale regelingen",
    note: "Decentrale regelingen (gemeente/provincie/waterschap).",
  },
  open_raadsinformatie: {
    label: "Open Raadsinformatie",
    note: "Uitgeschakeld tot SOURCE_ORI_ENABLED; dekking is deelname-afhankelijk.",
  },
};

/** Document types with an extra UX caveat in the filter sidebar. */
export const DOCUMENT_TYPE_NOTES: Partial<Record<DocumentType, string>> = {
  Internetconsultatie:
    "Alleen open consultaties (geen gesloten historiek).",
  Wetgevingskalender: "Voortgang wetgeving (WGK) en EU-implementatie (EUR).",
  "Lokale regeling": "CVDR — gemeentelijke, provinciale en waterschapsregelingen.",
  Raadsinformatie:
    "ORI — alleen zichtbaar als de bron is ingeschakeld (Fase D).",
};

export const TOPICS: Topic[] = [
  "biodiversiteit",
  "circulaire economie",
  "klimaat",
  "energie",
  "landbouw",
  "duurzaam inkopen",
  "mensenrechten",
  "arbeidsmarkt",
  "internationale handel",
  "ondernemerschap",
];

export const POLITICAL_PARTIES = [
  "GroenLinks-PvdA",
  "VVD",
  "PVV",
  "NSC",
  "D66",
  "CDA",
  "SP",
  "PvdD",
  "ChristenUnie",
  "SGP",
  "BBB",
  "DENK",
  "FVD",
  "Volt",
];

export const POLITICIANS = [
  "minister LVVN",
  "minister KGG",
  "staatssecretaris IenW",
  "Kamerlid GroenLinks-PvdA",
  "Kamerlid VVD",
  "Kamerlid D66",
  "Kamerlid PvdD",
  "Kamerlid BBB",
];

export const COMMITTEES = [
  "Commissie LVVN",
  "Commissie KGG",
  "Commissie IenW",
  "Commissie EZ",
  "Commissie Financiën",
  "Commissie Buitenlandse Zaken",
];

/** NL-only sub-scope filter — not the NL/EU top-level switcher (see `AreaSwitcher`). */
export const REGIONAL_SCOPES: RegionalScope[] = [
  {
    id: "nl-national",
    name: "Nederland Nationaal",
    description: "Rijksoverheid, Staten-Generaal en landelijke bekendmakingen",
  },
  {
    id: "nl-eu",
    name: "Nederland & EU",
    description: "Europese dossiers met Nederlandse impact",
  },
  {
    id: "nl-regional",
    name: "Provinciaal",
    description: "Provinciale staten en regionale beleidsstukken",
  },
];

export const SEARCH_HELP = {
  title: "Zoekhulp",
  items: [
    {
      title: "Exacte woordgroepen",
      body: 'Plaats frasen tussen dubbele aanhalingstekens, bijvoorbeeld "agrarisch natuurbeheer".',
    },
    {
      title: "OR",
      body: "Scheid alternatieven met | of OR. Een document matcht als minstens één term voorkomt.",
    },
    {
      title: "AND",
      body: 'Gebruik AND tussen termen (of tussen OR-groepen) om te eisen dat beide voorkomen, bijvoorbeeld biodiversiteit AND natuurherstel, of natuur OR biodiversiteit AND circulair OR biobased.',
    },
    {
      title: "Wildcards",
      body: "Gebruik * aan het einde van een woord, bijvoorbeeld natuurherstel*.",
    },
    {
      title: "Uitsluiten",
      body: "Sluit termen uit met een minteken, bijvoorbeeld -meststoffen.",
    },
    {
      title: "Titel of volledige tekst",
      body: "De zoekservice scant titel, samenvatting en bodytekst. Matches in de titel wegen zwaarder.",
    },
  ],
};

export const DEMO_BANNER =
  "Demonstratiemodus actief — u werkt met voorbeelddata totdat live overheidsbronnen zijn gekoppeld.";

/**
 * Shown instead of `DEMO_BANNER` once real documents have been synced via
 * `/admin/sources` while still in demo mode (local session, no Supabase
 * Auth). Synced documents are cached in this browser's local storage.
 */
export const HYBRID_BANNER = (liveDocumentCount: number) =>
  `Hybride modus — lokale sessie, ${liveDocumentCount} live document${
    liveDocumentCount === 1 ? "" : "en"
  } gesynchroniseerd van overheidsbronnen (naast voorbeelddata).`;

export const GUEST_LIVE_BANNER =
  "Gastmodus — echte bronnen, geen account. NL- en EU-data worden automatisch gesynchroniseerd.";

export const GUEST_LIVE_BANNER_WITH_DOCS = (liveDocumentCount: number) =>
  `Gastmodus — echte bronnen, geen account · ${liveDocumentCount} document${
    liveDocumentCount === 1 ? "" : "en"
  } in deze browser`;

export const AUTO_SYNC_IN_PROGRESS = (area: "NL" | "EU" | "both") => {
  if (area === "both") return "Bezig met dagelijkse sync (NL + EU)…";
  return area === "NL"
    ? "Bezig met dagelijkse sync (Nederland)…"
    : "Bezig met dagelijkse sync (EU)…";
};
