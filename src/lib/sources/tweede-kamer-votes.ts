import type { Document, VoteParty, VotingResult, VotingStatus } from "@/lib/types";
import { TK_ODATA } from "@/lib/sources/tweede-kamer";

const GUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface TkStemmingRaw {
  Id: string;
  Soort?: string | null;
  Naam?: string | null;
  FractieNaam?: string | null;
  FractieGrootte?: number | null;
  Vergissing?: boolean;
  GewijzigdOp?: string | null;
  ApiGewijzigdOp?: string | null;
}

interface TkBesluitRaw {
  Id: string;
  Soort?: string | null;
  BesluitTekst?: string | null;
  Status?: string | null;
  GewijzigdOp?: string | null;
  ApiGewijzigdOp?: string | null;
  Stemming?: TkStemmingRaw[];
}

interface TkZaakRaw {
  Id: string;
  Datum?: string | null;
  GewijzigdOp?: string | null;
  Besluit?: TkBesluitRaw[];
}

interface TkDocumentWithZaakRaw {
  Id: string;
  Datum?: string | null;
  Zaak?: TkZaakRaw[];
}

function sideFromSoort(soort: string | null | undefined): VoteParty["side"] {
  const value = (soort ?? "").toLowerCase();
  if (value.startsWith("voor")) return "for";
  if (value.startsWith("tegen")) return "against";
  return "abstain";
}

function statusFromBesluit(besluit: TkBesluitRaw | undefined): VotingStatus {
  const soort = (besluit?.Soort ?? "").toLowerCase();
  if (soort.includes("aangenomen")) return "aangenomen";
  if (soort.includes("verworpen")) return "verworpen";
  if (soort.includes("aangehouden") || soort.includes("ingetrokken")) {
    return "onbekend";
  }
  return besluit ? "onbekend" : "in_behandeling";
}

/**
 * Try to resolve live voting data for a document via the Tweede Kamer OData
 * graph: Document -> Zaak -> Besluit -> Stemming. Returns null when the
 * document has no GUID-shaped externalId, has no linked decision yet, or the
 * request fails for any reason — callers should fall back to demo data.
 */
export async function fetchVotingForDocument(
  externalId: string,
): Promise<VotingResult | null> {
  if (!GUID_RE.test(externalId)) return null;

  try {
    const url =
      `${TK_ODATA}/Document(${externalId})` +
      `?$expand=Zaak($expand=Besluit($expand=Stemming))`;
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate: 0 },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as TkDocumentWithZaakRaw;
    const zaak = data.Zaak?.[0];
    if (!zaak) return null;

    const besluiten = zaak.Besluit ?? [];
    const votingBesluit = [...besluiten]
      .filter((b) => (b.Stemming?.length ?? 0) > 0)
      .sort((a, b) =>
        (b.ApiGewijzigdOp ?? "").localeCompare(a.ApiGewijzigdOp ?? ""),
      )[0];
    const ingediendBesluit = besluiten.find((b) =>
      (b.Soort ?? "").toLowerCase().startsWith("ingediend"),
    );
    const decisionBesluit =
      votingBesluit ??
      besluiten.find((b) => (b.Soort ?? "").toLowerCase().startsWith("stemmen"));

    if (!votingBesluit && !decisionBesluit) {
      return {
        status: "in_behandeling",
        submittedAt: zaak.Datum ?? data.Datum ?? undefined,
        forCount: 0,
        againstCount: 0,
        abstainCount: 0,
        parties: [],
        source: "live",
        events: [
          {
            date: zaak.Datum ?? data.Datum ?? new Date().toISOString(),
            label: "Ingediend",
          },
        ],
      };
    }

    const parties: VoteParty[] = (votingBesluit?.Stemming ?? []).map(
      (stemming) => ({
        party: stemming.FractieNaam || stemming.Naam || "Onbekende fractie",
        seats: stemming.FractieGrootte ?? 0,
        side: sideFromSoort(stemming.Soort),
      }),
    );

    const forCount = parties
      .filter((p) => p.side === "for")
      .reduce((sum, p) => sum + p.seats, 0);
    const againstCount = parties
      .filter((p) => p.side === "against")
      .reduce((sum, p) => sum + p.seats, 0);
    const abstainCount = parties
      .filter((p) => p.side === "abstain")
      .reduce((sum, p) => sum + p.seats, 0);

    const events: VotingResult["events"] = [
      {
        date: ingediendBesluit?.GewijzigdOp ?? zaak.Datum ?? data.Datum ?? new Date().toISOString(),
        label: "Ingediend",
      },
    ];
    if (votingBesluit) {
      events.push({
        date: votingBesluit.GewijzigdOp ?? votingBesluit.ApiGewijzigdOp ?? new Date().toISOString(),
        label: votingBesluit.BesluitTekst?.trim() || "Gestemd",
      });
    }

    return {
      status: statusFromBesluit(decisionBesluit),
      submittedAt: zaak.Datum ?? data.Datum ?? undefined,
      votedAt: votingBesluit?.GewijzigdOp ?? votingBesluit?.ApiGewijzigdOp ?? undefined,
      forCount,
      againstCount,
      abstainCount,
      parties,
      source: "live",
      events,
    };
  } catch {
    return null;
  }
}

/** Approximate Tweede Kamer 2023-zetelverdeling, used for demo voting data. */
const DEMO_FRACTIES: Array<{ party: string; seats: number }> = [
  { party: "PVV", seats: 37 },
  { party: "GroenLinks-PvdA", seats: 25 },
  { party: "VVD", seats: 24 },
  { party: "NSC", seats: 20 },
  { party: "D66", seats: 9 },
  { party: "BBB", seats: 7 },
  { party: "CDA", seats: 5 },
  { party: "SP", seats: 5 },
  { party: "FVD", seats: 3 },
  { party: "PvdD", seats: 3 },
  { party: "ChristenUnie", seats: 3 },
  { party: "SGP", seats: 3 },
  { party: "DENK", seats: 3 },
  { party: "Volt", seats: 2 },
  { party: "JA21", seats: 1 },
];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic, seeded "voorbeeld-stemuitslag" for documents without live
 * vote data — always returns the same result for the same document id so the
 * UI is stable across renders.
 */
export function buildDemoVotingResult(seedKey: string, submittedAt?: string): VotingResult {
  const rand = mulberry32(hashString(seedKey));
  const parties: VoteParty[] = DEMO_FRACTIES.map((fractie) => {
    const roll = rand();
    const side: VoteParty["side"] =
      roll < 0.08 ? "abstain" : roll < 0.54 ? "against" : "for";
    return { party: fractie.party, seats: fractie.seats, side };
  });

  const forCount = parties
    .filter((p) => p.side === "for")
    .reduce((sum, p) => sum + p.seats, 0);
  const againstCount = parties
    .filter((p) => p.side === "against")
    .reduce((sum, p) => sum + p.seats, 0);
  const abstainCount = parties
    .filter((p) => p.side === "abstain")
    .reduce((sum, p) => sum + p.seats, 0);

  const status: VotingStatus = forCount > againstCount ? "aangenomen" : "verworpen";
  const submitted = submittedAt ?? new Date().toISOString();
  const votedDate = new Date(submitted);
  votedDate.setDate(votedDate.getDate() + 7);

  return {
    status,
    submittedAt: submitted,
    votedAt: votedDate.toISOString(),
    forCount,
    againstCount,
    abstainCount,
    parties,
    source: "demo",
    events: [
      { date: submitted, label: "Ingediend" },
      {
        date: votedDate.toISOString(),
        label: status === "aangenomen" ? "Aangenomen" : "Verworpen",
      },
    ],
  };
}

/**
 * Resolve voting data for a document: try the live Tweede Kamer API first
 * (when the externalId looks like a real GUID), and fall back to a seeded
 * demo result otherwise. Never throws.
 */
export async function resolveVotingForDocument(
  document: Document,
): Promise<VotingResult> {
  const live = await fetchVotingForDocument(document.externalId);
  if (live) return live;
  return buildDemoVotingResult(document.id, document.publishedAt);
}
