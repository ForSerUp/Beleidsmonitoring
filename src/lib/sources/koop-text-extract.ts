import { XMLParser } from "fast-xml-parser";
import type { Document } from "@/lib/types";
import { bodyLooksSubstantive } from "@/lib/archive/text-quality";

const ARCHIVE_MAX_BYTES = 100 * 1024 * 1024;
const ARCHIVE_MAX_CHARS = 2_000_000;
const PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
const PREVIEW_MAX_CHARS = 20_000;

export type KoopExtractOptions = {
  archiveMode?: boolean;
};

function limitsFor(archiveMode: boolean) {
  return archiveMode
    ? { maxBytes: ARCHIVE_MAX_BYTES, maxChars: ARCHIVE_MAX_CHARS }
    : { maxBytes: PREVIEW_MAX_BYTES, maxChars: PREVIEW_MAX_CHARS };
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function collectXmlText(node: unknown, parts: string[]): void {
  if (node == null) return;
  if (typeof node === "string" || typeof node === "number") {
    const text = String(node).trim();
    if (text) parts.push(text);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectXmlText(item, parts);
    return;
  }
  if (typeof node === "object") {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectXmlText(value, parts);
    }
  }
}

async function fetchTextFromUrl(
  url: string,
  limits: { maxBytes: number; maxChars: number },
): Promise<string | null> {
  const response = await fetch(url.replace(/^http:/i, "https:"), {
    headers: { Accept: "text/html,application/xml,text/xml,application/pdf,*/*" },
    next: { revalidate: 0 },
  });
  if (!response.ok) return null;

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > limits.maxBytes) return null;

  if (contentType.includes("pdf") || url.toLowerCase().endsWith(".pdf")) {
    try {
      const { default: pdfParse } = await import("pdf-parse");
      const result = await pdfParse(buffer);
      const text = result.text?.trim();
      return text ? truncate(text, limits.maxChars) : null;
    } catch {
      return null;
    }
  }

  const raw = buffer.toString("utf8");
  if (
    contentType.includes("xml") ||
    url.toLowerCase().endsWith(".xml") ||
    raw.trimStart().startsWith("<?xml") ||
    raw.trimStart().startsWith("<")
  ) {
    // Prefer XML parse when content looks like markup; HTML also starts with <
    // so only treat as XML when content-type/url/xml declaration say so, else strip HTML.
    const treatAsXml =
      contentType.includes("xml") ||
      url.toLowerCase().endsWith(".xml") ||
      raw.trimStart().startsWith("<?xml");
    if (treatAsXml) {
      const parser = new XMLParser({
        ignoreAttributes: true,
        removeNSPrefix: true,
        trimValues: true,
      });
      const parsed = parser.parse(raw);
      const parts: string[] = [];
      collectXmlText(parsed, parts);
      const text = parts.join(" ");
      return text ? truncate(text, limits.maxChars) : null;
    }
  }

  const text = contentType.includes("html") || raw.includes("<")
    ? stripHtml(raw)
    : raw.trim();
  return text ? truncate(text, limits.maxChars) : null;
}

function withExtractMetadata(
  doc: Document,
  patch: Record<string, string | number | boolean | null>,
  bodyText: string,
): Document {
  const processedAt = new Date().toISOString();
  return {
    ...doc,
    bodyText,
    summary: doc.summary || bodyText.slice(0, 500),
    metadata: {
      ...doc.metadata,
      ...patch,
      textExtractedAt: processedAt,
      resourceProcessedAt: processedAt,
      resourceExtracted: true,
    },
  };
}

function withExtractFailure(
  doc: Document,
  note: string,
): Document {
  const processedAt = new Date().toISOString();
  return {
    ...doc,
    metadata: {
      ...doc.metadata,
      resourceNote: note,
      resourceProcessedAt: processedAt,
      resourceExtracted: false,
    },
  };
}

const OEP_URL_SOURCES = new Set([
  "officiele_bekendmakingen",
  "rijksoverheid",
  "eerste_kamer",
]);

/** Candidate publication URLs for OEP-family docs (html → xml → pdf fallbacks). */
export function oepCandidateUrls(doc: Document): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (value: string | null | undefined) => {
    const url = value?.trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };

  push(doc.sourceUrl);
  const identifier =
    typeof doc.metadata.identifier === "string"
      ? doc.metadata.identifier.trim()
      : typeof doc.externalId === "string"
        ? doc.externalId.trim()
        : "";
  if (identifier && !identifier.includes("/")) {
    const base = `https://zoek.officielebekendmakingen.nl/${identifier}`;
    push(`${base}.html`);
    push(`${base}.xml`);
    push(`${base}.pdf`);
  }
  return urls;
}

/** Fetch HTML/PDF/XML from the document's publication URL (OEP-family sources). */
export async function enrichOfficieleBekendmakingWithText(
  doc: Document,
  options: KoopExtractOptions = {},
): Promise<Document> {
  if (!OEP_URL_SOURCES.has(doc.source)) return doc;
  if (doc.metadata.textExtractedAt || doc.metadata.resourceProcessedAt) {
    if (doc.metadata.resourceExtracted === true || bodyLooksSubstantive(doc.bodyText)) {
      return doc;
    }
    // Allow retry when a previous attempt marked processed but extracted nothing.
  }

  const limits = limitsFor(options.archiveMode === true);
  const candidates = oepCandidateUrls(doc);
  if (candidates.length === 0) {
    return withExtractFailure(doc, "Geen publicatie-URL voor tekstextractie");
  }

  try {
    let bestText: string | null = null;
    let bestUrl: string | null = null;

    for (const url of candidates) {
      const text = await fetchTextFromUrl(url, limits);
      if (!text) continue;
      if (
        !bestText ||
        text.length > bestText.length ||
        (bodyLooksSubstantive(text) && !bodyLooksSubstantive(bestText))
      ) {
        bestText = text;
        bestUrl = url;
      }
      if (bodyLooksSubstantive(text) && text.length > 400) break;
    }

    if (!bestText || !bestUrl) {
      return withExtractFailure(
        doc,
        "Geen extracteerbare tekst op publicatie-URL",
      );
    }

    return withExtractMetadata(
      doc,
      { extractSource: "oep_url", extractUrl: bestUrl },
      bestText,
    );
  } catch (error) {
    return withExtractFailure(
      doc,
      error instanceof Error ? error.message : "OEP-tekstextractie mislukt",
    );
  }
}

/** Fetch and parse BWB toestand XML for full regulation text. */
export async function enrichBwbWithText(
  doc: Document,
  options: KoopExtractOptions = {},
): Promise<Document> {
  if (doc.source !== "bwb") return doc;
  if (doc.metadata.textExtractedAt || doc.metadata.resourceProcessedAt) {
    if (doc.metadata.resourceExtracted === true || bodyLooksSubstantive(doc.bodyText)) {
      return doc;
    }
  }

  const xmlUrl =
    typeof doc.metadata.toestandXmlUrl === "string"
      ? doc.metadata.toestandXmlUrl
      : null;
  if (!xmlUrl) {
    return withExtractFailure(doc, "Geen BWB toestand-XML URL");
  }

  const limits = limitsFor(options.archiveMode === true);

  try {
    const text = await fetchTextFromUrl(xmlUrl, limits);
    if (!text) {
      return withExtractFailure(
        doc,
        "BWB toestand-XML bevatte geen platte tekst",
      );
    }
    return withExtractMetadata(
      doc,
      { extractSource: "bwb_toestand_xml", extractUrl: xmlUrl },
      text,
    );
  } catch (error) {
    return withExtractFailure(
      doc,
      error instanceof Error ? error.message : "BWB-tekstextractie mislukt",
    );
  }
}

/** Unified archive extract entry for KOOP-family sources. */
export async function enrichKoopDocumentWithText(
  doc: Document,
  options: KoopExtractOptions = {},
): Promise<Document> {
  if (OEP_URL_SOURCES.has(doc.source)) {
    // Keep original source identity (rijksoverheid / eerste_kamer / OEP).
    return enrichOfficieleBekendmakingWithText(doc, options);
  }
  if (doc.source === "bwb") {
    return enrichBwbWithText(doc, options);
  }
  return doc;
}
