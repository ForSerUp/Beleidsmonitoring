import { isPlausibleProcedureId, normalizeCelex } from "@/lib/eu/identifiers";
import type { Document } from "@/lib/types";

export interface IngestionRejectReason {
  code:
    | "sig_only_title"
    | "uuid_title"
    | "empty_title"
    | "no_identifier"
    | "oj_noise"
    | "proxy_noise";
  detail: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROXY_SOURCES = new Set(["council_register", "comitology_register"]);

/** OJ signature / internal Cellar codes — not human-readable titles. */
export function isSigOnlyTitle(title: string | null | undefined): boolean {
  if (!title) return true;
  const trimmed = title.trim();
  if (!trimmed) return true;
  if (/^SIG:/i.test(trimmed)) return true;
  // Cellar emits both `L_202690629_SIG` and compacted `L_202690673SIG`.
  if (/^[LC]_\d{6,}(_)?SIG$/i.test(trimmed)) return true;
  if (/^[LC]_\d+(_\d+)?(_)?SIG$/i.test(trimmed)) return true;
  if (/^L_\d+(_)?SIG$/i.test(trimmed)) return true;
  if (/^C_\d+(_)?SIG$/i.test(trimmed)) return true;
  if (/^SIGN[_/]/i.test(trimmed)) return true;
  if (UUID_RE.test(trimmed)) return true;
  return false;
}

export function hasOfficialIdentifier(document: Document): boolean {
  if (normalizeCelex(document.celexNumber)) return true;
  if (document.cellarUuid?.trim()) return true;
  if (document.source === "have_your_say" && document.externalId) return true;
  if (document.metadata?.reference) return true;
  if (document.comNumber?.trim()) return true;
  if (isPlausibleProcedureId(document.procedureId)) return true;
  if (document.epDocumentNumber?.trim()) return true;
  if (document.councilDocumentNumber?.trim()) return true;
  if (document.actId?.trim()) return true;
  return false;
}

function isWeakProxyDocument(document: Document): boolean {
  if (!PROXY_SOURCES.has(document.source)) return false;
  if (normalizeCelex(document.celexNumber)) return false;
  if (document.comNumber?.trim()) return false;
  if (isPlausibleProcedureId(document.procedureId)) return false;
  // Keep substantive proxy rows that already have a Cellar work identity.
  if (document.cellarUuid?.trim() && (document.title?.trim().length ?? 0) >= 40) {
    return false;
  }

  const title =
    document.titleNl?.trim() ||
    document.titleEn?.trim() ||
    document.title?.trim() ||
    "";
  // Reject empty / tiny shells only. Do NOT drop long "Note from …" /
  // "Implementing Regulation …" titles — those are the useful proxy signal.
  if (title.length < 24) return true;
  if (/^(note|information|implementing|delegated)\s*$/i.test(title)) return true;
  if (/^(note|information)\s*[:.-]?\s*$/i.test(title)) return true;
  return false;
}

export function getIngestionRejectReason(
  document: Document,
): IngestionRejectReason | null {
  const titleEn = document.titleEn ?? document.title;
  const titleNl = document.titleNl ?? document.title;

  if (!titleEn?.trim() && !titleNl?.trim()) {
    return { code: "empty_title", detail: "Geen titel beschikbaar" };
  }

  const primaryTitle = titleNl?.trim() || titleEn?.trim() || "";
  if (isSigOnlyTitle(primaryTitle)) {
    return {
      code: "sig_only_title",
      detail: `Technische titel: ${primaryTitle.slice(0, 40)}`,
    };
  }

  if (UUID_RE.test(primaryTitle)) {
    return { code: "uuid_title", detail: "Titel is alleen Cellar-UUID" };
  }

  if (
    document.source === "official_journal" &&
    !normalizeCelex(document.celexNumber) &&
    isSigOnlyTitle(titleEn)
  ) {
    return {
      code: "oj_noise",
      detail: "Publicatieblad-publicatie zonder CELEX of leesbare titel",
    };
  }

  if (isWeakProxyDocument(document)) {
    return {
      code: "proxy_noise",
      detail:
        "Proxy-bron zonder CELEX/COM/procedure en met te zwakke titel — niet als primaire coverage",
    };
  }

  if (!hasOfficialIdentifier(document)) {
    return {
      code: "no_identifier",
      detail: "Geen CELEX, Cellar-UUID, COM-nummer of HYS-referentie",
    };
  }

  return null;
}

export function filterEuDocuments(documents: Document[]): {
  accepted: Document[];
  rejected: Array<{ document: Document; reason: IngestionRejectReason }>;
} {
  const accepted: Document[] = [];
  const rejected: Array<{ document: Document; reason: IngestionRejectReason }> =
    [];

  for (const document of documents) {
    const reason = getIngestionRejectReason(document);
    if (reason) {
      rejected.push({ document, reason });
    } else {
      accepted.push(document);
    }
  }

  return { accepted, rejected };
}
