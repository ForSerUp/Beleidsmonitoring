export const ALLOWED_ATTACHMENT_HOSTS = new Set([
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

export function isAllowedAttachmentHost(hostname: string): boolean {
  if (ALLOWED_ATTACHMENT_HOSTS.has(hostname)) return true;
  return hostname.endsWith(".europa.eu");
}

export function parseAllowedAttachmentUrl(
  target: string,
): { ok: true; url: URL } | { ok: false; error: string; status: number } {
  if (!target) {
    return { ok: false, error: "url is verplicht", status: 400 };
  }
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return { ok: false, error: "Ongeldige url", status: 400 };
  }
  if (parsed.protocol !== "https:" || !isAllowedAttachmentHost(parsed.hostname)) {
    return {
      ok: false,
      error: "Deze bron is niet toegestaan voor de bijlage-proxy",
      status: 400,
    };
  }
  return { ok: true, url: parsed };
}

export function normalizeContentType(contentType: string | null): string {
  return (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isPdfContentType(contentType: string | null): boolean {
  const mime = normalizeContentType(contentType);
  return mime === "application/pdf" || mime === "application/x-pdf";
}

export function isDocxContentType(contentType: string | null): boolean {
  const mime = normalizeContentType(contentType);
  return (
    mime.includes("wordprocessingml") ||
    mime === "application/msword" ||
    mime.includes("ms-word")
  );
}

export function isDocxResponse(
  contentType: string,
  pathname: string,
): boolean {
  if (isDocxContentType(contentType)) return true;
  const lower = pathname.toLowerCase();
  return (
    (!contentType || contentType.includes("octet-stream")) &&
    (lower.endsWith(".docx") || lower.endsWith(".doc"))
  );
}

export function isPdfResponse(
  contentType: string,
  pathname: string,
): boolean {
  const type = contentType.toLowerCase();
  if (type.includes("pdf")) return true;
  if (
    (!type || type.includes("octet-stream")) &&
    pathname.toLowerCase().endsWith(".pdf")
  ) {
    return true;
  }
  return false;
}

export function escapeHtml(value: string): string {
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

export function attachmentErrorPage(
  message: string,
  sourceUrl: string,
): Response {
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
  return new Response(html, {
    status: 502,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export const ATTACHMENT_FETCH_TIMEOUT_MS = 15000;

export async function fetchAllowedAttachment(
  url: URL,
  signal?: AbortSignal,
  accept = "application/pdf,application/octet-stream,text/html,*/*",
): Promise<Response> {
  return fetch(url.toString(), {
    headers: { Accept: accept },
    signal,
    next: { revalidate: 0 },
  });
}
