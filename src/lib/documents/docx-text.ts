/** Extract plain text from a DOCX buffer (for search indexing). */
export async function extractDocxPlainText(
  buffer: Buffer,
): Promise<string | null> {
  try {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    const text = result.value?.trim();
    return text ? text : null;
  } catch (error) {
    console.warn(
      "DOCX-tekstextractie mislukt:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}
