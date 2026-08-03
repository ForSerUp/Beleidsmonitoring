import { NextResponse } from "next/server";
import {
  ATTACHMENT_FETCH_TIMEOUT_MS,
  attachmentErrorPage,
  fetchAllowedAttachment,
  isPdfResponse,
  normalizeContentType,
  parseAllowedAttachmentUrl,
} from "@/lib/documents/attachment-proxy";

export const runtime = "nodejs";

/**
 * Haalt een PDF server-side op bij een toegestane overheidsbron en geeft die
 * same-origin terug (inline embed in iframe).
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

    if (!upstream.ok || !upstream.body) {
      return attachmentErrorPage(
        `PDF kon niet worden geladen bij de bron (HTTP ${upstream.status}).`,
        parsedUrl.url.toString(),
      );
    }

    const upstreamType = normalizeContentType(
      upstream.headers.get("content-type"),
    );

    if (upstreamType.includes("html") || upstreamType.startsWith("text/")) {
      return attachmentErrorPage(
        `Dit bestand is geen PDF (${upstreamType || "HTML"}). Open of download het bestand rechtstreeks bij de bron.`,
        parsedUrl.url.toString(),
      );
    }

    if (!isPdfResponse(upstreamType, parsedUrl.url.pathname)) {
      const label = upstreamType || "onbekend type";
      return attachmentErrorPage(
        `Dit bestand is geen PDF (${label}). Gebruik de document-preview voor Word-bestanden.`,
        parsedUrl.url.toString(),
      );
    }

    const rawName =
      parsedUrl.url.pathname.split("/").filter(Boolean).pop() || "document";
    const filename = rawName.toLowerCase().endsWith(".pdf")
      ? rawName
      : `${rawName}.pdf`;

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": upstreamType.includes("pdf")
          ? upstream.headers.get("content-type") ?? "application/pdf"
          : "application/pdf",
        "Content-Disposition": `inline; filename="${filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "PDF ophalen duurde te lang."
        : "PDF kon niet worden opgehaald bij de bron.";
    return attachmentErrorPage(message, parsedUrl.url.toString());
  } finally {
    clearTimeout(timeout);
  }
}
