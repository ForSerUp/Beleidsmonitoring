import { NextResponse } from "next/server";
import {
  ATTACHMENT_FETCH_TIMEOUT_MS,
  attachmentErrorPage,
  escapeHtml,
  fetchAllowedAttachment,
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
  img { max-width: 100%; height: auto; }
  a { color: #1d4ed8; }
`;

function looksLikeBotChallenge(html: string, status: number): boolean {
  if (status === 202) return true;
  if (html.length < 4000) {
    const lower = html.toLowerCase();
    if (
      lower.includes("captcha") ||
      lower.includes("challenge-platform") ||
      lower.includes("cf-browser-verification") ||
      lower.includes("enable javascript") ||
      lower.includes("pardon our interruption")
    ) {
      return true;
    }
  }
  return false;
}

function extractBodyHtml(html: string): string {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return bodyMatch?.[1] ?? html;
}

function sanitizeHtmlFragment(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son\w+\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function wrapPreviewHtml(bodyHtml: string, title: string, sourceUrl: string): Response {
  const html = `<!doctype html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <base href="${escapeHtml(sourceUrl)}" />
    <title>${escapeHtml(title)}</title>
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
 * Haalt HTML-documenten server-side op bij toegestane EU/NL-bronnen en geeft
 * die same-origin terug voor inline iframe-preview (zoals DOCX→HTML via Mammoth).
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
      "text/html,application/xhtml+xml,*/*",
    );
    const raw = await upstream.text();
    const upstreamType = normalizeContentType(
      upstream.headers.get("content-type"),
    );

    if (!upstream.ok) {
      return attachmentErrorPage(
        `HTML kon niet worden geladen bij de bron (HTTP ${upstream.status}).`,
        parsedUrl.url.toString(),
      );
    }

    if (looksLikeBotChallenge(raw, upstream.status)) {
      return attachmentErrorPage(
        "Deze bronpagina blokkeert server-side preview (bot-check). Open het HTML-document rechtstreeks bij de bron.",
        parsedUrl.url.toString(),
      );
    }

    const isHtml =
      upstreamType.includes("html") ||
      parsedUrl.url.pathname.toLowerCase().endsWith(".html") ||
      /<html[\s>]/i.test(raw);
    if (!isHtml) {
      return attachmentErrorPage(
        `Dit bestand is geen HTML (${upstreamType || "onbekend type"}).`,
        parsedUrl.url.toString(),
      );
    }

    const title =
      parsedUrl.url.pathname.split("/").filter(Boolean).pop() || "Document";
    const body = sanitizeHtmlFragment(extractBodyHtml(raw));
    return wrapPreviewHtml(body, title, parsedUrl.url.toString());
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "HTML ophalen duurde te lang."
        : "HTML-preview kon niet worden gemaakt.";
    return attachmentErrorPage(message, parsedUrl.url.toString());
  } finally {
    clearTimeout(timeout);
  }
}
