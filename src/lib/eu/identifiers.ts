/**
 * Canonical EU identifier helpers — shared by matching, dedup, context, and
 * dossier seeding so `2025/0261(COD)` ↔ `2025/0261` and
 * `COM(2024) 123 final` ↔ `COM(2024) 123` resolve consistently.
 */

const PROCEDURE_RE =
  /^((?:19|20)\d{2})\/(\d{1,4})(?:\(([A-Z]{2,4})\))?$/i;

export function isPlausibleProcedureId(
  procedureId: string | null | undefined,
): procedureId is string {
  if (!procedureId?.trim()) return false;
  const trimmed = procedureId.trim();
  if (trimmed.toLowerCase() === "onbekend") return false;
  const match = trimmed.match(PROCEDURE_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const current = new Date().getFullYear();
  return year >= 1990 && year <= current + 2;
}

/** Lowercase slash-form; keeps typed suffix when present. */
export function normalizeProcedureId(
  value: string | null | undefined,
): string | null {
  if (!isPlausibleProcedureId(value)) return null;
  const trimmed = value!.trim().replace(/^(\d{4})-(\d+)/, "$1/$2");
  const match = trimmed.match(PROCEDURE_RE);
  if (!match) return null;
  const year = match[1];
  const num = String(Number(match[2]));
  const type = match[3]?.toUpperCase();
  return type ? `${year}/${num}(${type})`.toLowerCase() : `${year}/${num}`;
}

/** Year/number core without procedure type — for fuzzy procedure equality. */
export function procedureIdCore(
  value: string | null | undefined,
): string | null {
  const normalized = normalizeProcedureId(value);
  if (!normalized) return null;
  return normalized.replace(/\([a-z]{2,4}\)$/i, "");
}

export function procedureIdsMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const coreA = procedureIdCore(a);
  const coreB = procedureIdCore(b);
  if (!coreA || !coreB || coreA !== coreB) return false;

  const fullA = normalizeProcedureId(a);
  const fullB = normalizeProcedureId(b);
  if (!fullA || !fullB) return false;

  // Both typed → require same type; typed vs bare → accept (same core).
  const typedA = fullA.includes("(");
  const typedB = fullB.includes("(");
  if (typedA && typedB) return fullA === fullB;
  return true;
}

/** Prefer typed OEIL id when merging two procedure refs for the same core. */
export function preferProcedureId(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  if (!isPlausibleProcedureId(a) && !isPlausibleProcedureId(b)) return null;
  if (!isPlausibleProcedureId(a)) return b!.trim();
  if (!isPlausibleProcedureId(b)) return a!.trim();
  if (!procedureIdsMatch(a, b)) return a!.trim();
  const aHasType = /\([A-Z]{2,4}\)$/i.test(a!.trim());
  const bHasType = /\([A-Z]{2,4}\)$/i.test(b!.trim());
  if (bHasType && !aHasType) return b!.trim();
  return a!.trim();
}

export function normalizeCelex(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const cleaned = value.trim().replace(/\s+/g, "").toUpperCase();
  // Typical CELEX: 32024R1234, 52024PC0123; rectifications: 32023R2782R(03)
  if (!/^[0-9A-Z]{5,}(\([0-9A-Z]+\))?$/.test(cleaned)) return null;
  return cleaned;
}

export function celexNumbersMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizeCelex(a);
  const nb = normalizeCelex(b);
  return Boolean(na && nb && na === nb);
}

/**
 * Canonical COM form: `COM(YYYY) N` (no "final"/spacing variants).
 */
export function normalizeComNumber(
  value: string | null | undefined,
): string | null {
  if (!value?.trim()) return null;
  const match = value
    .trim()
    .match(/\bCOM\s*\(\s*(\d{4})\s*\)\s*(\d{1,4})\b/i);
  if (!match) return null;
  return `COM(${match[1]}) ${Number(match[2])}`;
}

export function comNumbersMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizeComNumber(a);
  const nb = normalizeComNumber(b);
  return Boolean(na && nb && na === nb);
}

export function comNumberFromCelex(
  celex: string | null | undefined,
): string | null {
  const normalized = normalizeCelex(celex);
  if (!normalized) return null;
  const match = normalized.match(/^5(\d{4})PC(\d+)/i);
  if (!match) return null;
  return `COM(${match[1]}) ${Number(match[2])}`;
}
