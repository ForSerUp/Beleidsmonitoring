import { hasSearchIntent, parseQuery } from "@/lib/search/parse-query";
import type { QueryGroup } from "@/lib/types";

/** Keep CE packs tight: broad OR terms (hergebruik/recycling × grondstoffen/…) explode FTS and hit statement_timeout. */
const CE_CIRCULAR = ["circulaire", "circulair", "circulariteit"];
const CE_ECONOMY = ["economie", "economisch"];

function escapeWebsearchToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed;
  if (/[^\p{L}\p{N}_*-]/u.test(trimmed)) {
    return `"${trimmed.replace(/"/g, "")}"`;
  }
  return trimmed;
}

function collectLowerTokens(group: QueryGroup): string[] {
  const fromPhrases = group.phrases.flatMap((phrase) => phrase.split(/\s+/));
  return [...group.terms, ...fromPhrases, ...group.wildcards].map((t) =>
    t.toLowerCase(),
  );
}

function matchesCirculaire(tokens: string[]): boolean {
  return tokens.some(
    (t) =>
      t.includes("circulair") ||
      t.includes("circulariteit") ||
      t === "ce" ||
      t.includes("circulaire"),
  );
}

function matchesEconomie(tokens: string[]): boolean {
  return tokens.some(
    (t) =>
      t.includes("economie") ||
      t.includes("economisch") ||
      t.includes("grondstof"),
  );
}

function orJoin(tokens: string[]): string {
  const unique = [...new Set(tokens.map(escapeWebsearchToken).filter(Boolean))];
  if (unique.length === 0) return "";
  if (unique.length === 1) return unique[0]!;
  // websearch_to_tsquery: use "or" (not pipe+parens — parens yield zero hits).
  return unique.join(" or ");
}

function baseGroupTokens(group: QueryGroup): string[] {
  const tokens: string[] = [];
  for (const phrase of group.phrases) {
    tokens.push(`"${phrase}"`);
  }
  for (const term of group.terms) {
    tokens.push(term);
  }
  for (const wildcard of group.wildcards) {
    tokens.push(`${wildcard}*`);
  }
  return tokens;
}

/** One OR-group, or CE split into two AND-aligned synonym groups. */
function expandGroupParts(group: QueryGroup): string[] {
  const tokens = collectLowerTokens(group);
  const isCeQuery =
    group.phrases.some((p) => p.includes("circulaire economie")) ||
    (matchesCirculaire(tokens) && matchesEconomie(tokens));

  if (isCeQuery) {
    const circular = orJoin([
      ...CE_CIRCULAR,
      ...group.phrases
        .filter((p) => p.toLowerCase().includes("circul"))
        .map((p) => `"${p}"`),
      ...group.terms.filter((t) => matchesCirculaire([t.toLowerCase()])),
    ]);
    const economy = orJoin([
      ...CE_ECONOMY,
      ...group.phrases
        .filter((p) => p.toLowerCase().includes("econom"))
        .map((p) => `"${p}"`),
      ...group.terms.filter((t) => matchesEconomie([t.toLowerCase()])),
    ]);
    return [circular, economy].filter(Boolean);
  }

  const expanded = baseGroupTokens(group);
  if (matchesCirculaire(tokens)) {
    expanded.push(...CE_CIRCULAR);
  }
  if (matchesEconomie(tokens)) {
    expanded.push(...CE_ECONOMY);
  }

  const joined = orJoin(expanded);
  return joined ? [joined] : [];
}

/**
 * Expand a UI query into a websearch_to_tsquery-friendly string:
 * - OR within parsed groups (aligned with parse-query / score.ts)
 * - AND between groups (and between CE circular/economy dimensions)
 * - CE synonym pack for circulaire economie-style queries
 */
export function expandFtsQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;

  const parsed = parseQuery(trimmed);
  if (!hasSearchIntent(parsed)) return trimmed;

  const andParts = parsed.groups.flatMap(expandGroupParts).filter(Boolean);
  if (andParts.length === 0) return trimmed;
  return andParts.join(" ");
}
