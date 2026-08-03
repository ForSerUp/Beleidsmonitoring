import { NextResponse } from "next/server";
import {
  ATTACHMENT_FETCH_TIMEOUT_MS,
  attachmentErrorPage,
  fetchAllowedAttachment,
  isDocxResponse,
  isPdfResponse,
  normalizeContentType,
  parseAllowedAttachmentUrl,
} from "@/lib/documents/attachment-proxy";

export const runtime = "nodejs";

const PREVIEW_STYLES = `
  body {
    font-family: Georgia, "Times New Roman", serif;
    color: #1e293b;
    background: #fff;
    margin: 0;
    padding: 24px 32px 48px;
    line-height: 1.6;
    font-size: 15px;
  }
  h1, h2, h3, h4 { color: #0f172a; line-height: 1.3; }
  p { margin: 0 0 1em; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  td, th { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
  ul, ol { margin: 0 0 1em 1.25em; }
`;

function wrapPreviewHtml(bodyHtml: string, title: string): Response {
  const html = `<!doctype html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <style>${PREVIEW_STYLES}</style>
  </head>
  <body>${bodyHtml}</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, max-age=300",
    },
  });
}

/**
 * Converteert DOCX-bijlagen server-side naar HTML voor inline preview.
 * PDF's blijven via `/api/documents/pdf`; deze route is voor Word e.d.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsedUrl = parseAllowedAttachmentUrl(searchParams.get("url") ?? "");
  if (!parsedUrl.ok) {
    return NextResponse.json(
      { ok: false, error: parsedUrl.error },
      { status: parsedUrl.status },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    ATTACHMENT_FETCH_TIMEOUT_MS,
  );

  try {
    const upstream = await fetchAllowedAttachment(
      parsedUrl.url,
      controller.signal,
    );

    if (!upstream.ok) {
      return attachmentErrorPage(
        `Bijlage kon niet worden geladen bij de bron (HTTP ${upstream.status}).`,
        parsedUrl.url.toString(),
      );
    }

    const upstreamType = normalizeContentType(
      upstream.headers.get("content-type"),
    );

    if (upstreamType.includes("html") || upstreamType.startsWith("text/")) {
      return attachmentErrorPage(
        "Dit bestand is geen Word-document. Gebruik de PDF-tab of open de bron.",
        parsedUrl.url.toString(),
      );
    }

    if (isPdfResponse(upstreamType, parsedUrl.url.pathname)) {
      return attachmentErrorPage(
        "Dit is een PDF — gebruik de ingebouwde PDF-preview.",
        parsedUrl.url.toString(),
      );
    }

    if (!isDocxResponse(upstreamType, parsedUrl.url.pathname)) {
      return attachmentErrorPage(
        `Preview niet ondersteund voor dit bestandstype (${upstreamType || "onbekend"}).`,
        parsedUrl.url.toString(),
      );
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    const mammoth = await import("mammoth");
    const result = await mammoth.convertToHtml({ buffer });
    const title = parsedUrl.url.pathname.split("/").pop() ?? "Document";

    return wrapPreviewHtml(result.value, title);
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Bijlage ophalen duurde te lang."
        : "Word-preview kon niet worden gemaakt.";
    return attachmentErrorPage(message, parsedUrl.url.toString());
  } finally {
    clearTimeout(timeout);
  }
}
