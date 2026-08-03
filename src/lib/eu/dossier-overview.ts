import type {
  Document,
  EuDocumentType,
  LegislativeDossier,
  ProcedureType,
} from "@/lib/types";

export interface DocumentPhaseGroup {
  key: string;
  label: string;
  documents: Document[];
  /** When false, empty phase means N/A for this procedure type — not an API miss. */
  applicable: boolean;
}

const DOCUMENT_PHASES: Array<{
  key: string;
  label: string;
  types: EuDocumentType[];
}> = [
  {
    key: "consultation",
    label: "Consultatie & voorbereiding",
    types: [
      "cwp_initiative",
      "call_for_evidence",
      "public_consultation",
      "impact_assessment",
    ],
  },
  {
    key: "proposal",
    label: "Commissievoorstel",
    types: ["commission_proposal", "com_document", "staff_working_document"],
  },
  {
    key: "ep",
    label: "Europees Parlement",
    types: [
      "draft_report",
      "committee_report",
      "opinion",
      "amendment",
      "legislative_resolution",
      "plenary_vote",
      "roll_call_vote",
    ],
  },
  {
    key: "council",
    label: "Raad",
    types: [
      "council_document",
      "presidency_compromise",
      "general_approach",
      "provisional_agreement",
    ],
  },
  {
    key: "publication",
    label: "Publicatieblad & geconsolideerde tekst",
    types: ["official_journal_publication", "consolidated_text", "corrigendum"],
  },
  {
    key: "delegated",
    label: "Delegated & implementing acts",
    types: ["delegated_act", "implementing_act", "comitology_document"],
  },
];

/** Phases that typically never exist for a given procedure family. */
const PHASE_APPLICABILITY: Record<ProcedureType, Record<string, boolean>> = {
  ordinary_legislative_procedure: {
    consultation: true,
    proposal: true,
    ep: true,
    council: true,
    publication: true,
    delegated: true,
  },
  consultation_procedure: {
    consultation: true,
    proposal: true,
    ep: true,
    council: true,
    publication: true,
    delegated: false,
  },
  consent_procedure: {
    consultation: false,
    proposal: true,
    ep: true,
    council: true,
    publication: true,
    delegated: false,
  },
  non_legislative_procedure: {
    consultation: false,
    proposal: false,
    ep: true,
    council: false,
    publication: false,
    delegated: false,
  },
  budgetary_procedure: {
    consultation: false,
    proposal: true,
    ep: true,
    council: true,
    publication: true,
    delegated: false,
  },
  delegated_act: {
    consultation: false,
    proposal: false,
    ep: true,
    council: false,
    publication: true,
    delegated: true,
  },
  implementing_act: {
    consultation: false,
    proposal: false,
    ep: true,
    council: false,
    publication: true,
    delegated: true,
  },
};

const TYPE_TO_PHASE = new Map<EuDocumentType, string>();
for (const phase of DOCUMENT_PHASES) {
  for (const type of phase.types) {
    TYPE_TO_PHASE.set(type, phase.key);
  }
}

export function isPhaseApplicable(
  procedureType: ProcedureType | null | undefined,
  phaseKey: string,
): boolean {
  if (!procedureType) return true;
  const map = PHASE_APPLICABILITY[procedureType];
  if (!map) return true;
  return map[phaseKey] !== false;
}

export function emptyPhaseMessage(options: {
  applicable: boolean;
  enrichTried: boolean;
  /** True when enrich ran but no COM/CELEX was available to query Cellar. */
  missingIdentifiers?: boolean;
}): string {
  if (!options.applicable) {
    return "Niet van toepassing voor dit type procedure";
  }
  if (options.enrichTried && options.missingIdentifiers) {
    return "Nog geen officiële bron gekoppeld — geen COM/CELEX bekend (mogelijk nog niet gepubliceerd)";
  }
  if (options.enrichTried) {
    return "Nog geen officiële bron gekoppeld — niets gevonden in de beschikbare API’s";
  }
  return "Nog geen officiële bron gekoppeld";
}

/** Infer a better procedure type when identifiers say INI/NLE but the dossier still claims OLP. */
export function inferProcedureTypeFromDossier(
  dossier: LegislativeDossier,
  documents: Document[],
): ProcedureType {
  const fromId = dossier.procedureId?.match(/\(([A-Z]+)\)\s*$/i)?.[1]?.toUpperCase();
  if (fromId === "INI" || fromId === "INL" || fromId === "NLE") {
    return "non_legislative_procedure";
  }
  if (fromId === "BUD" || fromId === "DEC" || fromId === "GBD") {
    return "budgetary_procedure";
  }
  if (fromId === "DEA") return "delegated_act";
  if (fromId === "COD") return "ordinary_legislative_procedure";
  if (fromId === "CNS") return "consultation_procedure";
  if (fromId === "APP" || fromId === "AVC") return "consent_procedure";

  const docType = documents.find((d) => d.procedureType)?.procedureType;
  if (docType && docType !== "ordinary_legislative_procedure") return docType;

  // EP-only shell without COM/CELEX — treat as non-legislative for phase N/A.
  const hasComOrCelex = Boolean(dossier.comNumber || dossier.celexNumber);
  const onlyEp = documents.length > 0 && documents.every(
    (d) =>
      d.source === "ep_open_data" ||
      d.source === "ep_legislative_observatory" ||
      [
        "draft_report",
        "committee_report",
        "opinion",
        "amendment",
        "legislative_resolution",
        "plenary_vote",
        "roll_call_vote",
      ].includes(String(d.documentType)),
  );
  if (!hasComOrCelex && onlyEp && dossier.procedureType === "ordinary_legislative_procedure") {
    return "non_legislative_procedure";
  }

  return dossier.procedureType;
}

/** Groups linked documents by legislative phase for the dossier detail page. */
export function groupDocumentsByPhase(
  documents: Document[],
  procedureType?: ProcedureType | null,
): DocumentPhaseGroup[] {
  const byPhase = new Map<string, Document[]>();
  for (const phase of DOCUMENT_PHASES) {
    byPhase.set(phase.key, []);
  }
  const other: Document[] = [];

  for (const doc of documents) {
    const phaseKey = TYPE_TO_PHASE.get(doc.documentType as EuDocumentType);
    if (phaseKey) {
      byPhase.get(phaseKey)!.push(doc);
    } else {
      other.push(doc);
    }
  }

  const groups: DocumentPhaseGroup[] = DOCUMENT_PHASES.map((phase) => ({
    key: phase.key,
    label: phase.label,
    applicable: isPhaseApplicable(procedureType, phase.key),
    documents: (byPhase.get(phase.key) ?? []).sort((a, b) =>
      b.publishedAt.localeCompare(a.publishedAt),
    ),
  }));

  if (other.length > 0) {
    groups.push({
      key: "other",
      label: "Overige documenten",
      applicable: true,
      documents: other.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    });
  }

  return groups;
}

/** Official-metadata summary — no invented facts. */
export function buildDossierIntro(dossier: LegislativeDossier, documents: Document[]): string {
  const parts: string[] = [];

  if (dossier.summary && dossier.summary !== dossier.title) {
    parts.push(dossier.summary);
  } else if (documents.length > 0) {
    const proposal = documents.find((d) => d.documentType === "commission_proposal");
    if (proposal?.summary) {
      parts.push(proposal.summary);
    }
  }

  const meta: string[] = [];
  if (dossier.procedureId && dossier.procedureId !== "onbekend") {
    meta.push(`Procedure ${dossier.procedureId}`);
  }
  if (dossier.comNumber) meta.push(dossier.comNumber);
  if (dossier.celexNumber) meta.push(`CELEX ${dossier.celexNumber}`);
  if (meta.length > 0) {
    parts.push(meta.join(" · "));
  }

  if (parts.length === 0) {
    return "Nog geen officiële samenvatting beschikbaar — alleen metadata van gekoppelde documenten.";
  }
  return parts.join("\n\n");
}

export interface RelatedDossierLink {
  dossier: LegislativeDossier;
  reason: string;
}

/** High-confidence related dossiers only (procedure, COM, CELEX). */
export function findRelatedDossiers(
  dossier: LegislativeDossier,
  allDossiers: LegislativeDossier[],
): RelatedDossierLink[] {
  const related: RelatedDossierLink[] = [];
  const seen = new Set<string>();

  const push = (other: LegislativeDossier, reason: string) => {
    if (seen.has(other.id)) return;
    seen.add(other.id);
    related.push({ dossier: other, reason });
  };

  for (const other of allDossiers) {
    if (other.id === dossier.id) continue;

    if (
      dossier.procedureId &&
      dossier.procedureId !== "onbekend" &&
      other.procedureId === dossier.procedureId
    ) {
      push(other, "Zelfde procedure");
      continue;
    }

    if (
      dossier.comNumber &&
      other.comNumber &&
      dossier.comNumber.toLowerCase() === other.comNumber.toLowerCase()
    ) {
      push(other, "Zelfde COM-nummer");
      continue;
    }

    if (
      dossier.celexNumber &&
      other.celexNumber &&
      dossier.celexNumber.toLowerCase() === other.celexNumber.toLowerCase()
    ) {
      push(other, "Zelfde CELEX-nummer");
      continue;
    }
  }

  // Weaker links: overlapping policy areas (only if no stronger link yet).
  if (dossier.policyAreas.length > 0) {
    const areas = new Set(dossier.policyAreas);
    for (const other of allDossiers) {
      if (other.id === dossier.id || seen.has(other.id)) continue;
      const overlap = other.policyAreas.filter((a) => areas.has(a));
      if (overlap.length >= 2) {
        push(other, `Gedeelde beleidsthema's (${overlap.slice(0, 2).join(", ")})`);
      }
    }
  }

  return related.slice(0, 12);
}

export function getDossierDisplayTitle(dossier: LegislativeDossier): string {
  return dossier.titleNl ?? dossier.title;
}

export function getDossierSubtitle(dossier: LegislativeDossier): string | null {
  const primary = getDossierDisplayTitle(dossier);
  if (dossier.titleEn && dossier.titleEn !== primary) return dossier.titleEn;
  if (!dossier.titleNl && dossier.titleEn) return dossier.titleEn;
  return null;
}
