/**
 * Heuristics to distinguish metadata stubs from substantive extracted text.
 */

const METADATA_STUB_MAX_CHARS = 280;

/** True when body text likely came from full extraction, not a title/creator stub. */
export function bodyLooksSubstantive(bodyText: string | null | undefined): boolean {
  const text = bodyText?.trim() ?? "";
  if (text.length < 120) return false;
  if (text.length <= METADATA_STUB_MAX_CHARS) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 18) return false;
  }
  return true;
}

/** True when archive extract marked the document as processed. */
export function hasResourceExtractFlag(
  metadata: Record<string, unknown> | undefined,
): boolean {
  return Boolean(metadata?.resourceProcessedAt || metadata?.textExtractedAt);
}

/**
 * True when extract actually produced usable text.
 * Do not trust resourceProcessedAt alone — TK sets it on permanent failures too.
 */
export function extractLooksSuccessful(
  metadata: Record<string, unknown> | undefined,
  bodyText: string | null | undefined,
  previousBodyText?: string | null,
): boolean {
  if (!metadata) return false;
  if (metadata.resourceExtracted === true) return true;
  if (metadata.resourceExtracted === false) return false;

  const body = bodyText?.trim() ?? "";
  const before = previousBodyText?.trim() ?? "";

  if (metadata.textExtractedAt) {
    if (bodyLooksSubstantive(body)) return true;
    if (body.length > before.length + 80) return true;
  }

  return false;
}

/**
 * Permanent extract failures where retry will not help (no asset, binary,
 * too large, empty PDF, etc.).
 */
export function isPermanentExtractSkip(
  metadata: Record<string, unknown> | undefined,
  sourceHasNoAsset: boolean,
): boolean {
  if (sourceHasNoAsset) return true;
  if (!metadata) return false;
  if (metadata.resourceExtracted === false) {
    const note = String(metadata.resourceNote ?? "");
    return /te groot|niet ondersteund|leverde geen tekst|Binaire bijlage|geen extracteerbare|bevatte geen platte tekst/i.test(
      note,
    );
  }
  return false;
}
