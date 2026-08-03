import type { Document } from "@/lib/types";

export interface IngestionRejectReason {
  code:
    | "sig_only_title"
    | "uuid_title"
    | "empty_title"
    | "no_identifier"
    | "oj_noise";
  detail: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** OJ signature / internal Cellar codes — not human-readable titles. */
export function isSigOnlyTitle(title: string | null | undefined): boolean {
  if (!title) return true;
  const trimmed = title.trim();
  if (!trimmed) return true;
  if (/^SIG:/i.test(trimmed)) return true;
  if (/^[LC]_\d{6,}_SIG$/i.test(trimmed)) return true;
  if (/^L_\d+_SIG$/i.test(trimmed)) return true;
  if (/^C_\d+_SIG$/i.test(trimmed)) return true;
  if (UUID_RE.test(trimmed)) return true;
  return false;
}

export function hasOfficialIdentifier(document: Document): boolean {
  if (document.celexNumber?.trim()) return true;
  if (document.cellarUuid?.trim()) return true;
  if (document.source === "have_your_say" && document.externalId) return true;
  if (document.metadata?.reference) return true;
  if (document.comNumber?.trim()) return true;
  if (document.procedureId?.trim()) return true;
  if (document.epDocumentNumber?.trim()) return true;
  if (document.councilDocumentNumber?.trim()) return true;
  if (document.actId?.trim()) return true;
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
    !document.celexNumber &&
    isSigOnlyTitle(titleEn)
  ) {
    return {
      code: "oj_noise",
      detail: "Publicatieblad-publicatie zonder CELEX of leesbare titel",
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
