import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Alleen bekende open-databronnen mogen via deze proxy opgehaald worden,
 * zodat de route niet als open SSRF-relay misbruikt kan worden.
 */
const ALLOWED_HOSTS = new Set([
  "gegevensmagazijn.tweedekamer.nl",
  "www.tweedekamer.nl",
  "tweedekamer.nl",
  "www.rijksoverheid.nl",
  "rijksoverheid.nl",
  "zoek.officielebekendmakingen.nl",
  "officielebekendmakingen.nl",
  "repository.overheid.nl",
  "zoekservice.overheid.nl",
  "wetten.overheid.nl",
  "www.internetconsultatie.nl",
  "internetconsultatie.nl",
  "www.eerstekamer.nl",
  "eerstekamer.nl",
  "publications.europa.eu",
  "eur-lex.europa.eu",
  "ec.europa.eu",
  "commission.europa.eu",
  "op.europa.eu",
  "europa.eu",
]);

function isAllowedPdfHost(hostname: string): boolean {
  if (ALLOWED_HOSTS.has(hostname)) return true;
  return hostname.endsWith(".europa.eu");
}

const FETCH_TIMEOUT_MS = 15000;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

/**
 * Nette Nederlandstalige foutpagina i.p.v. een kale JSON-error, zodat de
 * iframe in de PDF-tab altijd iets leesbaars toont bij een mislukte fetch.
 */
function errorPage(message: string, sourceUrl: string): NextResponse {
  const html = `<!doctype html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <style>
      body { font-family: system-ui, sans-serif; color: #334155; background: #f8fafc; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; padding: 24px; }
      .card { max-width: 420px; }
      a { color: #1d4ed8; }
    </style>
  </head>
  <body>
    <div class="card">
      <p>${escapeHtml(message)}</p>
      <p><a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Open het bestand rechtstreeks bij de bron &rarr;</a></p>
    </div>
  </body>
</html>`;
  return new NextResponse(html, {
    status: 502,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/**
 * Haalt een PDF/bijlage server-side op bij een toegestane overheidsbron en
 * geeft die same-origin terug. Dit omzeilt X-Frame-Options/CSP-headers van
 * de bron die inline embedden vanuit de browser blokkeren.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const target = searchParams.get("url");

  if (!target) {
    return NextResponse.json(
      { ok: false, error: "url is verplicht" },
      { status: 400 },
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Ongeldige url" },
      { status: 400 },
    );
  }

  if (parsed.protocol !== "https:" || !isAllowedPdfHost(parsed.hostname)) {
    return NextResponse.json(
      { ok: false, error: "Deze bron is niet toegestaan voor de PDF-proxy" },
      { status: 400 },
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: { Accept: "application/pdf,*/*" },
      signal: controller.signal,
      next: { revalidate: 0 },
    });

    if (!upstream.ok || !upstream.body) {
      return errorPage(
        `PDF kon niet worden geladen bij de bron (HTTP ${upstream.status}).`,
        parsed.toString(),
      );
    }

    const upstreamType = (upstream.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    const type = upstreamType.toLowerCase();

    // Never trust a `.pdf` pathname alone — EP Open Data invents doceo URLs that
    // return HTML (often HTTP 202). HTML/text must always fail closed.
    if (type.includes("html") || type.startsWith("text/")) {
      return errorPage(
        `Dit bestand is geen PDF (${upstreamType || "HTML"}). Open of download het bestand rechtstreeks bij de bron.`,
        parsed.toString(),
      );
    }

    const isPdf =
      type.includes("pdf") ||
      ((!type || type.includes("octet-stream")) &&
        parsed.pathname.toLowerCase().endsWith(".pdf"));

    // Tweede Kamer (and others) often serve DOCX/RTF/etc. on the same /resource
    // endpoint. Forcing application/pdf makes the browser PDF viewer hang on
    // "0 van 0". Show a clear message + download link instead.
    if (!isPdf) {
      const label = upstreamType || "onbekend type";
      return errorPage(
        `Dit bestand is geen PDF (${label}). Open of download het bestand rechtstreeks bij de bron.`,
        parsed.toString(),
      );
    }

    const rawName = parsed.pathname.split("/").filter(Boolean).pop() || "document";
    const filename = rawName.toLowerCase().endsWith(".pdf")
      ? rawName
      : `${rawName}.pdf`;

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": type.includes("pdf") ? upstreamType : "application/pdf",
        "Content-Disposition": `inline; filename="${filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "PDF ophalen duurde te lang."
        : "PDF kon niet worden opgehaald bij de bron.";
    return errorPage(message, parsed.toString());
  } finally {
    clearTimeout(timeout);
  }
}
