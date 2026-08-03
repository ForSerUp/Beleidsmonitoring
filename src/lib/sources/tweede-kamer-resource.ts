import type { Document } from "@/lib/types";
import { buildTweedeKamerResourceUrl } from "@/lib/sources/tweede-kamer";
import { extractDocxPlainText } from "@/lib/documents/docx-text";
import {
  isDocxContentType,
  normalizeContentType,
} from "@/lib/documents/attachment-proxy";

/** Preview caps for interactive HTTP sync (not archive workers). */
const PREVIEW_MAX_RESOURCE_BYTES = 15 * 1024 * 1024;
const PREVIEW_MAX_EXTRACTED_CHARS = 20000;
const PREVIEW_MAX_PDF_PAGES = 25;

/** Soft caps for archive workers — segment-friendly, not product UI limits. */
const ARCHIVE_MAX_RESOURCE_BYTES = 100 * 1024 * 1024;
const ARCHIVE_MAX_EXTRACTED_CHARS = 2_000_000;
const ARCHIVE_MAX_PDF_PAGES = 0; // 0 = all pages in pdf-parse

const PDF_MIME = "application/pdf";

export type EnrichResourceOptions = {
  /** When true, use archive caps (no interactive 25-page / 20k preview limits). */
  archiveMode?: boolean;
};

function limitsFor(archiveMode: boolean) {
  return archiveMode
    ? {
        maxBytes: ARCHIVE_MAX_RESOURCE_BYTES,
        maxChars: ARCHIVE_MAX_EXTRACTED_CHARS,
        maxPdfPages: ARCHIVE_MAX_PDF_PAGES,
      }
    : {
        maxBytes: PREVIEW_MAX_RESOURCE_BYTES,
        maxChars: PREVIEW_MAX_EXTRACTED_CHARS,
        maxPdfPages: PREVIEW_MAX_PDF_PAGES,
      };
}

function isTextMime(contentType: string): boolean {
  return contentType.startsWith("text/plain");
}

function isHtmlMime(contentType: string): boolean {
  return contentType.startsWith("text/html");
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

function truncate(text: string, max: number): string {
  const clean = text.replace(/[ \t]+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

async function extractPdfText(
  buffer: Buffer,
  maxPages: number,
): Promise<string | null> {
  try {
    const { default: pdfParse } = await import("pdf-parse");
    const result = await pdfParse(
      buffer,
      maxPages > 0 ? { max: maxPages } : undefined,
    );
    const text = result.text?.trim();
    return text ? text : null;
  } catch (error) {
    console.warn(
      "PDF-tekstextractie mislukt voor Tweede Kamer-bijlage:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

function withMetadata(
  doc: Document,
  patch: Record<string, string | number | boolean | null>,
): Document {
  return { ...doc, metadata: { ...doc.metadata, ...patch } };
}

/**
 * Haalt de bijlage (`/resource`) van een Tweede Kamer-document op en probeert
 * er platte tekst uit te halen, zodat volledige tekst doorzoekbaar wordt.
 *
 * - `application/pdf` → tekstextractie via `pdf-parse` (eerste pagina's).
 * - `text/plain` / `text/html` → tekst direct gebruiken (HTML gestript).
 * - `application/vnd...wordprocessingml.document` → mammoth tekstextractie.
 * - overige binaire types → bijlage gekoppeld, geen extractie.
 *
 * Faalt nooit: bij fouten wordt het originele document teruggegeven met een
 * verklarende notitie in `metadata.resourceNote`.
 */
export async function enrichDocumentWithResourceText(
  doc: Document,
  options: EnrichResourceOptions = {},
): Promise<Document> {
  if (doc.source !== "tweede_kamer") return doc;
  if (doc.metadata.resourceProcessedAt) return doc;

  const archiveMode = options.archiveMode === true;
  const limits = limitsFor(archiveMode);

  const contentType =
    typeof doc.metadata.contentType === "string" &&
    doc.metadata.contentType.length > 0
      ? normalizeContentType(doc.metadata.contentType)
      : null;
  if (!contentType) return doc;

  const contentLength =
    typeof doc.metadata.contentLength === "number"
      ? doc.metadata.contentLength
      : null;
  const resourceUrl = buildTweedeKamerResourceUrl(doc.externalId);
  const processedAt = new Date().toISOString();

  if (contentLength !== null && contentLength > limits.maxBytes) {
    return withMetadata(doc, {
      resourceUrl,
      resourceProcessedAt: processedAt,
      resourceExtracted: false,
      resourceNote:
        "Bijlage te groot voor automatische tekstextractie; alleen gekoppeld.",
      resourceArchiveMode: archiveMode,
    });
  }

  try {
    if (contentType === PDF_MIME) {
      const response = await fetch(resourceUrl, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`Bijlage-resource HTTP ${response.status}`);
      }
      const arrayBuffer = await response.arrayBuffer();
      const text = await extractPdfText(
        Buffer.from(arrayBuffer),
        limits.maxPdfPages,
      );
      if (!text) {
        return withMetadata(doc, {
          resourceUrl,
          resourceProcessedAt: processedAt,
          resourceExtracted: false,
          resourceNote:
            "PDF-bijlage gekoppeld; automatische tekstextractie leverde geen tekst op.",
          resourceArchiveMode: archiveMode,
        });
      }
      const extracted = truncate(text, limits.maxChars);
      return {
        ...doc,
        bodyText: extracted,
        summary:
          doc.summary && doc.summary.length > 40
            ? doc.summary
            : truncate(text, 400),
        metadata: {
          ...doc.metadata,
          resourceUrl,
          resourceProcessedAt: processedAt,
          resourceExtracted: true,
          resourceArchiveMode: archiveMode,
        },
      };
    }

    if (isDocxContentType(contentType)) {
      const response = await fetch(resourceUrl, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`Bijlage-resource HTTP ${response.status}`);
      }
      const text = await extractDocxPlainText(
        Buffer.from(await response.arrayBuffer()),
      );
      if (!text) {
        return withMetadata(doc, {
          resourceUrl,
          resourceProcessedAt: processedAt,
          resourceExtracted: false,
          resourceNote:
            "Word-bijlage gekoppeld; automatische tekstextractie leverde geen tekst op.",
          resourceArchiveMode: archiveMode,
        });
      }
      const extracted = truncate(text, limits.maxChars);
      return {
        ...doc,
        bodyText: extracted,
        summary:
          doc.summary && doc.summary.length > 40
            ? doc.summary
            : truncate(text, 400),
        metadata: {
          ...doc.metadata,
          resourceUrl,
          resourceProcessedAt: processedAt,
          resourceExtracted: true,
          resourceArchiveMode: archiveMode,
        },
      };
    }

    if (isTextMime(contentType) || isHtmlMime(contentType)) {
      const response = await fetch(resourceUrl, { next: { revalidate: 0 } });
      if (!response.ok) {
        throw new Error(`Bijlage-resource HTTP ${response.status}`);
      }
      const raw = await response.text();
      const text = isHtmlMime(contentType) ? stripHtml(raw) : raw;
      const extracted = truncate(text, limits.maxChars);
      return {
        ...doc,
        bodyText: extracted || doc.bodyText,
        summary:
          doc.summary && doc.summary.length > 40
            ? doc.summary
            : truncate(text, 400),
        metadata: {
          ...doc.metadata,
          resourceUrl,
          resourceProcessedAt: processedAt,
          resourceExtracted: true,
          resourceArchiveMode: archiveMode,
        },
      };
    }

    return withMetadata(doc, {
      resourceUrl,
      resourceProcessedAt: processedAt,
      resourceExtracted: false,
      resourceNote: `Binaire bijlage (${contentType}) gekoppeld; automatische tekstextractie wordt hiervoor niet ondersteund.`,
      resourceArchiveMode: archiveMode,
    });
  } catch (error) {
    return withMetadata(doc, {
      resourceUrl,
      resourceProcessedAt: processedAt,
      resourceExtracted: false,
      resourceNote: `Tekstextractie mislukt: ${
        error instanceof Error ? error.message : "onbekende fout"
      }.`,
      resourceArchiveMode: archiveMode,
    });
  }
}
