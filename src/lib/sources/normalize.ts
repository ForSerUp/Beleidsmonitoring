import type { DocumentType, Organisation } from "@/lib/types";

const TYPE_MAP: Record<string, DocumentType> = {
  kamerbrief: "Kamerbrief",
  "brief regering": "Kamerbrief",
  motie: "Motie",
  amendement: "Amendement",
  "schriftelijke vragen": "Schriftelijke vragen",
  "antwoord schriftelijke vragen": "Antwoord op Kamervragen",
  "antwoorden op kamervragen": "Antwoord op Kamervragen",
  "verslag van een commissiedebat": "Commissiedebat",
  commissiedebat: "Commissiedebat",
  "stenografisch verslag": "Plenair verslag",
  verslag: "Plenair verslag",
  wetsvoorstel: "Wetsvoorstel",
  "voorstel van wet": "Wetsvoorstel",
  beleidsnota: "Beleidsnota",
  initiatiefnota: "Beleidsnota",
  internetconsultatie: "Internetconsultatie",
  staatscourant: "Officiële bekendmaking",
  staatsblad: "Officiële bekendmaking",
  tractatenblad: "Officiële bekendmaking",
  bekendmaking: "Officiële bekendmaking",
  wet: "Wetsvoorstel",
  rijkswet: "Wetsvoorstel",
  "algemene maatregel van bestuur": "Wetsvoorstel",
  amvb: "Wetsvoorstel",
  "ministeriele regeling": "Wetsvoorstel",
  "ministeriële regeling": "Wetsvoorstel",
  // Specific CVDR / WGK / ORI patterns before generic "regeling"
  wetgevingskalender: "Wetgevingskalender",
  "wetgevingskalender item": "Wetgevingskalender",
  "voortgang wetgeving": "Wetgevingskalender",
  "eu-implementatie": "Wetgevingskalender",
  "lokale regeling": "Lokale regeling",
  "gemeentelijke regeling": "Lokale regeling",
  "provinciale regeling": "Lokale regeling",
  "waterschapsregeling": "Lokale regeling",
  "nadere regel": "Lokale regeling",
  beleidsregel: "Lokale regeling",
  cvdr: "Lokale regeling",
  raadsinformatie: "Raadsinformatie",
  agenda: "Raadsinformatie",
  besluit: "Raadsinformatie",
  raadsvoorstel: "Raadsinformatie",
  // Generic last — BWB national regulations
  regeling: "Wetsvoorstel",
  verordening: "Wetsvoorstel",
};

export function mapDocumentType(raw: string | null | undefined): DocumentType {
  if (!raw) return "Beleidsnota";
  const key = raw.trim().toLowerCase();
  if (TYPE_MAP[key]) return TYPE_MAP[key];
  // Longest pattern first so "lokale regeling" wins over "regeling".
  const patterns = Object.entries(TYPE_MAP).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [pattern, type] of patterns) {
    if (key.includes(pattern)) return type;
  }
  return "Beleidsnota";
}

const ORG_ALIASES: Array<{ match: RegExp; org: Organisation }> = [
  { match: /algemene zaken|\baz\b/i, org: "Algemene Zaken" },
  {
    match: /binnenlandse zaken|bzk/i,
    org: "Binnenlandse Zaken en Koninkrijksrelaties",
  },
  { match: /buitenlandse zaken|buza|bz(?![a-z])/i, org: "Buitenlandse Zaken" },
  { match: /defensie/i, org: "Defensie" },
  { match: /economische zaken|\bez\b|ezk/i, org: "Economische Zaken" },
  { match: /financi/i, org: "Financiën" },
  {
    match: /infrastructuur|waterstaat|ienw|i&w/i,
    org: "Infrastructuur en Waterstaat",
  },
  { match: /justitie|veiligheid|jenv/i, org: "Justitie en Veiligheid" },
  {
    match: /klimaat|groene groei|\bkgg\b/i,
    org: "Klimaat en Groene Groei",
  },
  {
    match: /landbouw|visserij|voedselzekerheid|natuur|\blvvn\b|\blnv\b/i,
    org: "Landbouw, Visserij, Voedselzekerheid en Natuur",
  },
  {
    match: /onderwijs|cultuur|wetenschap|\bocw\b/i,
    org: "Onderwijs, Cultuur en Wetenschap",
  },
  {
    match: /sociale zaken|werkgelegenheid|\bszw\b/i,
    org: "Sociale Zaken en Werkgelegenheid",
  },
  {
    match: /volksgezondheid|welzijn|sport|\bvws\b/i,
    org: "Volksgezondheid, Welzijn en Sport",
  },
  {
    match: /volkshuisvesting|ruimtelijke ordening|\bvro\b/i,
    org: "Volkshuisvesting en Ruimtelijke Ordening",
  },
  { match: /tweede kamer/i, org: "Tweede Kamer" },
  { match: /eerste kamer/i, org: "Eerste Kamer" },
  // Decentral — CVDR / ORI creators often look like "Gemeente X" / "Provincie Y"
  { match: /\bgemeente\b|\bcollaborative gemeente\b/i, org: "Gemeente" },
  { match: /\bprovincie\b|\bprovincial/i, org: "Provincie" },
  { match: /\bwaterschap\b|\bhoogheemraadschap\b/i, org: "Waterschap" },
];

export function mapOrganisation(
  raw: string | null | undefined,
  fallback: Organisation = "Tweede Kamer",
): Organisation {
  if (!raw) return fallback;
  for (const alias of ORG_ALIASES) {
    if (alias.match.test(raw)) return alias.org;
  }
  return fallback;
}

export function toIsoDate(value: string | null | undefined): string {
  if (!value) return new Date().toISOString();
  // dd-mm-yyyy
  const nl = value.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (nl) {
    return new Date(
      Number(nl[3]),
      Number(nl[2]) - 1,
      Number(nl[1]),
    ).toISOString();
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return new Date().toISOString();
}
