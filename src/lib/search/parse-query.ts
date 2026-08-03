import type { ParsedQuery, QueryGroup } from "@/lib/types";

const PHRASE_PLACEHOLDER_PREFIX = "\u0000PHRASE";

function createEmptyGroup(): QueryGroup {
  return { phrases: [], terms: [], wildcards: [] };
}

function groupHasContent(group: QueryGroup): boolean {
  return (
    group.phrases.length > 0 ||
    group.terms.length > 0 ||
    group.wildcards.length > 0
  );
}

/**
 * Parse a search query supporting:
 * - exact phrases in double quotes
 * - OR via `|` or the word OR (default relation between terms in a group)
 * - AND via the word AND, separating groups that must ALL match
 * - trailing wildcards `word*`
 * - negatives `-term`
 * - loose terms
 *
 * Example: `biodiversiteit AND natuurherstel` requires both terms.
 * Example: `biodiversiteit natuur AND circulair OR biobased` requires group 1
 * ("biodiversiteit" OR "natuur") AND group 2 ("circulair" OR "biobased").
 */
export function parseQuery(raw: string): ParsedQuery {
  const groups: QueryGroup[] = [];
  const negatives: string[] = [];

  const trimmed = raw.trim();
  if (!trimmed) {
    return { groups, negatives, raw, phrases: [], terms: [], wildcards: [] };
  }

  // Extract quoted phrases and replace with whitespace-safe placeholders so
  // that phrase boundaries survive tokenisation and AND/OR splitting below.
  const phrases: string[] = [];
  const withoutPhrases = trimmed.replace(/"([^"]+)"/g, (_match, inner: string) => {
    const cleaned = inner.trim();
    if (!cleaned) return "";
    const index = phrases.push(cleaned.toLowerCase()) - 1;
    return ` ${PHRASE_PLACEHOLDER_PREFIX}${index}\u0000 `;
  });

  const tokenParts = withoutPhrases
    .split(/\s+/)
    .flatMap((part) => part.split("|"))
    .map((t) => t.trim())
    .filter(Boolean);

  let currentGroup = createEmptyGroup();

  for (const token of tokenParts) {
    const upper = token.toUpperCase();

    if (upper === "AND") {
      if (groupHasContent(currentGroup)) {
        groups.push(currentGroup);
        currentGroup = createEmptyGroup();
      }
      continue;
    }

    if (upper === "OR" || token === "|") {
      continue;
    }

    if (token.startsWith(PHRASE_PLACEHOLDER_PREFIX)) {
      const index = Number(token.slice(PHRASE_PLACEHOLDER_PREFIX.length, -1));
      const phrase = phrases[index];
      if (phrase) currentGroup.phrases.push(phrase);
      continue;
    }

    if (token.startsWith("-") && token.length > 1) {
      const neg = token.slice(1).replace(/\*$/, "").toLowerCase();
      if (neg) {
        negatives.push(neg);
      }
      continue;
    }

    if (token.endsWith("*") && token.length > 1) {
      currentGroup.wildcards.push(token.slice(0, -1).toLowerCase());
      continue;
    }

    currentGroup.terms.push(token.toLowerCase());
  }

  if (groupHasContent(currentGroup)) {
    groups.push(currentGroup);
  }

  return {
    groups,
    negatives,
    raw,
    phrases: groups.flatMap((g) => g.phrases),
    terms: groups.flatMap((g) => g.terms),
    wildcards: groups.flatMap((g) => g.wildcards),
  };
}

export function hasSearchIntent(parsed: ParsedQuery): boolean {
  return parsed.groups.length > 0;
}

/** Alias used by search-service. */
export const hasSearchCriteria = hasSearchIntent;
