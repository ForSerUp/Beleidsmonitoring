"use client";

import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { Download, ExternalLink, FileText, Loader2, ScrollText } from "lucide-react";
import type { Document } from "@/lib/types";
import { getDocumentArea } from "@/lib/eu/constants";
import {
  SUMMARY_SOURCE_META_KEY,
  UNAVAILABLE_SUMMARY_MESSAGE,
  hasResolvedSummary,
  needsSummaryGeneration,
  type SummarySource,
} from "@/lib/documents/summarize";
import { upsertDocuments, upsertEuDocuments } from "@/lib/data/repository";
import { highlightText } from "@/lib/search/score";
import { parseQuery } from "@/lib/search/parse-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { buildTweedeKamerResourceUrl } from "@/lib/sources/tweede-kamer";
import {
  isDocxContentType,
  isPdfContentType,
} from "@/lib/documents/attachment-proxy";
import {
  resolveEpAttachmentUrl,
  resolveEpPdfUrl,
  resolveEpSourceUrl,
} from "@/lib/sources/eu/ep-open-data-client";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isPdfContentTypeLocal(contentType: string | null): boolean {
  if (!contentType) return false;
  return isPdfContentType(contentType);
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  return contentType.toLowerCase().includes("html");
}

/** TK/EU-bijlagen zonder MIME-hint: vaak Word, niet PDF. */
function shouldTryDocxPreview(
  contentType: string | null,
  allowMimeGuess: boolean,
  hasMetadataPdfUrl: boolean,
  hasMetadataDocxUrl: boolean,
): boolean {
  if (hasMetadataDocxUrl || isDocxContentType(contentType)) return true;
  if (!allowMimeGuess || hasMetadataPdfUrl) return false;
  if (contentType && isPdfContentType(contentType)) return false;
  if (contentType && isHtmlContentType(contentType)) return false;
  return !contentType;
}

function toEmbeddablePdfSrc(pdfUrl: string): string {
  if (pdfUrl.startsWith("/")) return pdfUrl;
  return `/api/documents/pdf?url=${encodeURIComponent(pdfUrl)}`;
}

function toDocxPreviewSrc(resourceUrl: string): string {
  return `/api/documents/preview?url=${encodeURIComponent(resourceUrl)}`;
}

function toHtmlPreviewSrc(htmlUrl: string): string {
  return `/api/documents/html?url=${encodeURIComponent(htmlUrl)}`;
}

function friendlyMimeLabel(contentType: string | null): string {
  if (!contentType) return "bestand";
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.includes("wordprocessingml") || mime.includes("msword")) {
    return "Word-document (DOCX/DOC)";
  }
  if (mime.includes("spreadsheetml") || mime.includes("excel")) {
    return "Excel-bestand";
  }
  if (mime.startsWith("image/")) return "afbeelding";
  if (mime.startsWith("text/")) return "tekstbestand";
  return mime;
}

function matchedTermsFromQuery(document: Document, query: string): string[] {
  const parsed = parseQuery(query);
  const terms = [...parsed.phrases, ...parsed.terms, ...parsed.wildcards];
  if (terms.length === 0) return [];
  const haystack =
    `${document.title} ${document.summary} ${document.bodyText}`.toLowerCase();
  return terms.filter((term) => haystack.includes(term.toLowerCase()));
}

/** Server-proxied bronnen voor inline PDF (iframe). */
function toEmbeddableSrc(pdfUrl: string): string {
  return toEmbeddablePdfSrc(pdfUrl);
}

function cacheUpdatedDocument(document: Document): void {
  if (getDocumentArea(document) === "EU") {
    upsertEuDocuments([document], { rebuildDossiers: false });
  } else {
    upsertDocuments([document]);
  }
}

export function DocumentReader({
  document,
  query,
  preferPdf = false,
  onDocumentUpdated,
}: {
  document: Document;
  query?: string;
  preferPdf?: boolean;
  /** Optional parent sync when summary is enriched. */
  onDocumentUpdated?: (document: Document) => void;
}) {
  const [showEmbed, setShowEmbed] = useState(true);
  const [resolvedDocument, setResolvedDocument] = useState(document);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    setResolvedDocument(document);
    setSummaryError(null);
  }, [document]);

  useEffect(() => {
    if (!needsSummaryGeneration(document)) {
      setSummaryLoading(false);
      return;
    }

    let cancelled = false;
    setSummaryLoading(true);
    setSummaryError(null);

    (async () => {
      try {
        const response = await fetch("/api/documents/summarize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ document }),
        });
        const data = (await response.json()) as {
          ok?: boolean;
          error?: string;
          document?: Document;
          summary?: string;
          source?: SummarySource;
        };
        if (cancelled) return;
        if (!response.ok || !data.ok || !data.document) {
          throw new Error(data.error || "Samenvatting ophalen mislukt");
        }
        setResolvedDocument(data.document);
        cacheUpdatedDocument(data.document);
        onDocumentUpdated?.(data.document);
      } catch (error) {
        if (cancelled) return;
        setSummaryError(
          error instanceof Error ? error.message : "Samenvatting mislukt",
        );
      } finally {
        if (!cancelled) setSummaryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Re-run when the underlying document identity/body changes, not on every
    // local summary patch (that would loop).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [
    document.id,
    document.externalId,
    document.summary,
    document.bodyText,
    document.metadata[SUMMARY_SOURCE_META_KEY],
  ]);

  const isDemoSeed = Boolean(resolvedDocument.metadata.isDemoSeed);
  const isTweedeKamer = resolvedDocument.source === "tweede_kamer";
  const isEpOpenData =
    resolvedDocument.source === "ep_open_data" ||
    resolvedDocument.source === "ep_legislative_observatory";
  const isEuDocument = getDocumentArea(resolvedDocument) === "EU";
  const rawMetadataPdfUrl =
    typeof resolvedDocument.metadata.pdfUrl === "string"
      ? (resolvedDocument.metadata.pdfUrl as string)
      : null;
  const rawMetadataDocxUrl =
    typeof resolvedDocument.metadata.docxUrl === "string"
      ? (resolvedDocument.metadata.docxUrl as string)
      : null;
  const rawMetadataHtmlUrl =
    typeof resolvedDocument.metadata.htmlUrl === "string"
      ? (resolvedDocument.metadata.htmlUrl as string)
      : null;
  const metadataPdfUrl = isEpOpenData
    ? resolveEpPdfUrl(rawMetadataPdfUrl)
    : rawMetadataPdfUrl;
  const metadataDocxUrl = isEpOpenData
    ? resolveEpAttachmentUrl(rawMetadataDocxUrl)
    : rawMetadataDocxUrl;
  const metadataHtmlUrl = isEpOpenData
    ? resolveEpAttachmentUrl(rawMetadataHtmlUrl)
    : rawMetadataHtmlUrl;
  const tkResourceUrl = isTweedeKamer
    ? buildTweedeKamerResourceUrl(resolvedDocument.externalId)
    : null;
  const epSourceUrl = isEpOpenData
    ? resolveEpSourceUrl({
        sourceUrl: resolvedDocument.sourceUrl,
        externalId: resolvedDocument.externalId,
        procedureId: resolvedDocument.procedureId,
        metadata: resolvedDocument.metadata,
      })
    : resolvedDocument.sourceUrl;
  const contentType =
    (resolvedDocument.metadata.contentType as string | null) ?? null;
  const contentLength =
    typeof resolvedDocument.metadata.contentLength === "number"
      ? resolvedDocument.metadata.contentLength
      : null;
  // Alleen echte PDF's inline embedden. DOCX → Mammoth HTML-preview (NL + EU).
  // Native HTML → `/api/documents/html` same-origin iframe.
  const canEmbedPdf =
    Boolean(metadataPdfUrl) ||
    (Boolean(tkResourceUrl) && isPdfContentTypeLocal(contentType));
  // TK may omit MIME on Word bijlagen; EU only previews DOCX when we have a URL.
  const canPreviewDocx =
    Boolean(metadataDocxUrl) ||
    shouldTryDocxPreview(
      contentType,
      isTweedeKamer,
      Boolean(metadataPdfUrl),
      false,
    );
  const canEmbedHtml =
    Boolean(metadataHtmlUrl) ||
    (isEuDocument &&
      !metadataPdfUrl &&
      !metadataDocxUrl &&
      (/\/TXT\/HTML\//i.test(epSourceUrl) || isHtmlContentType(contentType)));
  const pdfResourceUrl = metadataPdfUrl ?? (canEmbedPdf ? tkResourceUrl : null);
  const docxResourceUrl =
    metadataDocxUrl ??
    (canPreviewDocx && isTweedeKamer ? tkResourceUrl : null);
  const htmlResourceUrl =
    metadataHtmlUrl ?? (canEmbedHtml ? epSourceUrl : null);
  const downloadUrl =
    pdfResourceUrl ?? docxResourceUrl ?? htmlResourceUrl ?? tkResourceUrl;
  const embedSrc =
    canEmbedPdf && pdfResourceUrl ? toEmbeddableSrc(pdfResourceUrl) : null;
  const docxPreviewSrc =
    canPreviewDocx && docxResourceUrl
      ? toDocxPreviewSrc(docxResourceUrl)
      : null;
  const htmlPreviewSrc =
    canEmbedHtml && htmlResourceUrl
      ? toHtmlPreviewSrc(htmlResourceUrl)
      : null;
  // EU: prefer DOCX→HTML (reliable distribution/doc), then PDF, then HTML proxy
  // (EUR-Lex/portal pages often bot-check server-side fetches).
  const inlinePreviewSrc = isEuDocument
    ? docxPreviewSrc ?? embedSrc ?? htmlPreviewSrc
    : embedSrc ?? docxPreviewSrc ?? htmlPreviewSrc;
  const defaultTab =
    inlinePreviewSrc &&
    (preferPdf || docxPreviewSrc || htmlPreviewSrc || isEuDocument)
      ? "bijlage"
      : "tekst";

  const matchedTerms = useMemo(
    () => (query ? matchedTermsFromQuery(resolvedDocument, query) : []),
    [resolvedDocument, query],
  );

  const summarySource = resolvedDocument.metadata[
    SUMMARY_SOURCE_META_KEY
  ] as SummarySource | undefined;
  const summaryText = hasResolvedSummary(resolvedDocument)
    ? resolvedDocument.summary
    : summaryLoading
      ? ""
      : resolvedDocument.summary;
  const summaryUnavailable =
    summarySource === "unavailable" ||
    summaryText === UNAVAILABLE_SUMMARY_MESSAGE;

  const highlightedSummary = useMemo(
    () => (summaryText ? highlightText(summaryText, matchedTerms) : ""),
    [summaryText, matchedTerms],
  );

  const highlightedBody = useMemo(
    () => highlightText(resolvedDocument.bodyText, matchedTerms),
    [resolvedDocument.bodyText, matchedTerms],
  );

  return (
    <Tabs defaultValue={defaultTab} className="w-full">
      <TabsList>
        <TabsTrigger value="tekst" className="gap-1.5">
          <ScrollText className="h-3.5 w-3.5" />
          Tekst
        </TabsTrigger>
        <TabsTrigger value="bijlage" className="gap-1.5">
          <FileText className="h-3.5 w-3.5" />
          Bijlage
        </TabsTrigger>
      </TabsList>

      <TabsContent value="tekst" className="space-y-4">
        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Samenvatting
          </h3>
          {summaryLoading ? (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Samenvatting wordt gemaakt…
            </p>
          ) : summaryError && !hasResolvedSummary(resolvedDocument) ? (
            <p className="text-sm text-slate-500">
              Geen samenvatting beschikbaar
              <span className="mt-1 block text-xs text-slate-400">
                {summaryError}
              </span>
            </p>
          ) : summaryUnavailable ? (
            <p className="text-sm text-slate-500">
              {UNAVAILABLE_SUMMARY_MESSAGE}
            </p>
          ) : summaryText ? (
            <p
              className="text-sm leading-relaxed text-slate-700 [&_mark]:rounded-sm [&_mark]:bg-amber-100 [&_mark]:px-0.5"
              dangerouslySetInnerHTML={{ __html: highlightedSummary }}
            />
          ) : (
            <p className="text-sm text-slate-500">
              {UNAVAILABLE_SUMMARY_MESSAGE}
            </p>
          )}
        </div>
        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Volledige tekst
          </h3>
          <p
            className="whitespace-pre-line text-sm leading-relaxed text-slate-700 [&_mark]:rounded-sm [&_mark]:bg-amber-100 [&_mark]:px-0.5"
            dangerouslySetInnerHTML={{ __html: highlightedBody }}
          />
        </div>
      </TabsContent>

      <TabsContent value="bijlage">
        {inlinePreviewSrc ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <FileText className="h-5 w-5 shrink-0 text-blue-700" />
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {isDemoSeed
                      ? "Voorbeeldbijlage (demomodus)"
                      : htmlPreviewSrc && inlinePreviewSrc === htmlPreviewSrc
                        ? "HTML-document"
                        : docxPreviewSrc && inlinePreviewSrc === docxPreviewSrc
                          ? "Word-document (HTML-preview)"
                          : "PDF-document"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {isDemoSeed
                      ? "Geen echte bijlage — dit document is voorbeelddata."
                      : [
                          resolvedDocument.metadata.ojReference as string | null,
                          resolvedDocument.celexNumber,
                          resolvedDocument.comNumber,
                          resolvedDocument.metadata.nummer as string | null,
                          contentType,
                          contentLength ? formatBytes(contentLength) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") ||
                        (isEuDocument
                          ? "EU-bron via Publications Office / EUR-Lex"
                          : "Tweede Kamer open data")}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isDemoSeed && (
                  <Badge variant="warning">Demo-document</Badge>
                )}
                <Button asChild size="sm" variant="outline">
                  <a href={downloadUrl ?? epSourceUrl} target="_blank" rel="noopener noreferrer">
                    <Download className="h-3.5 w-3.5" />
                    Open in nieuw tabblad
                  </a>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowEmbed((v) => !v)}
                >
                  {showEmbed ? "Verberg preview" : "Toon preview"}
                </Button>
              </div>
            </div>
            {showEmbed && (
              <div className="overflow-hidden rounded-2xl border border-slate-200">
                <iframe
                  src={inlinePreviewSrc}
                  title={`Bijlage-preview: ${resolvedDocument.title}`}
                  className="h-[70vh] w-full bg-white"
                />
              </div>
            )}
          </div>
        ) : downloadUrl && !isPdfContentTypeLocal(contentType) && !canPreviewDocx && !canEmbedHtml ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 px-6 py-10 text-center">
            <FileText className="h-10 w-10 text-amber-600" />
            <p className="text-sm font-medium text-slate-900">
              Geen preview — dit is een {friendlyMimeLabel(contentType)}
            </p>
            <p className="max-w-md text-xs text-slate-600">
              Dit bestandstype kan niet inline worden getoond (
              {contentType}
              {contentLength ? ` · ${formatBytes(contentLength)}` : ""}
              ). Download of open het bestand bij de bron, of bekijk de tekst in
              het tabblad Tekst.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild size="sm">
                <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                  <Download className="h-3.5 w-3.5" />
                  Bestand downloaden / openen
                </a>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={epSourceUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Bron openen
                </a>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center">
            <FileText className="h-10 w-10 text-slate-400" />
            <p className="text-sm font-medium text-slate-900">
              {isEuDocument
                ? "Geen inline preview beschikbaar voor dit EU-document"
                : "Geen PDF-weergave beschikbaar voor deze bron"}
            </p>
            <p className="max-w-sm text-xs text-slate-500">
              {isEuDocument
                ? "Er is geen betrouwbare PDF/DOCX/HTML-bijlage beschikbaar. Bekijk de tekst in het tabblad Tekst of open de officiële HTML-bronpagina."
                : "Bekijk de volledige tekst in het tabblad Tekst, of open het document rechtstreeks bij de bron."}
            </p>
            <Button asChild size="sm" variant="outline">
              <a href={epSourceUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Bron openen
              </a>
            </Button>
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}

export function formatDocumentDate(iso: string): string {
  return format(parseISO(iso), "d MMMM yyyy", { locale: nl });
}
