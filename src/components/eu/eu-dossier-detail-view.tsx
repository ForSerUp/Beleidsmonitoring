"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ArrowLeft,
  BookmarkPlus,
  ExternalLink,
  FileQuestion,
  FileText,
  Globe2,
  Hash,
  Link2,
  ListPlus,
  Loader2,
  RefreshCw,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { addDocumentToList, listLists } from "@/lib/data/repository";
import {
  EP_COMMITTEE_NAMES,
  EU_DOCUMENT_TYPE_LABELS,
  EU_STATUS_LABELS,
  LEGISLATIVE_STAGE_LABELS,
  PROCEDURE_TYPE_LABELS,
} from "@/lib/eu/constants";
import {
  buildDossierIntro,
  emptyPhaseMessage,
  findRelatedDossiers,
  getDossierDisplayTitle,
  getDossierSubtitle,
  groupDocumentsByPhase,
  inferProcedureTypeFromDossier,
} from "@/lib/eu/dossier-overview";
import type { EnrichAttempt } from "@/lib/eu/dossier-enrich";
import {
  getDocumentsForDossier,
  getEuDocuments,
  getEuDossierById,
  getEuDossiers,
  refreshEuDossiers,
  upsertEuDocuments,
  upsertEuDossiers,
} from "@/lib/eu/store";
import {
  buildTimelineFromDocuments,
  institutionDisplayLabel,
} from "@/lib/eu/timeline";
import type { DossierTimelineEvent, EuDocumentType, LegislativeDossier } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DocumentReader } from "@/components/documents/document-reader";
import { EuMonitorFormDialog } from "@/components/eu/eu-monitor-form-dialog";
import { euDocumentDisplayTitle } from "@/lib/eu/document-context";

const ENRICH_PROGRESS_STEPS = [
  "Catalogus scannen…",
  "Cellar / EUR-Lex + EP parallel…",
  "Have Your Say…",
  "COM/CELEX nabewerking…",
  "Koppelen…",
] as const;

const ENRICH_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h
const TIMELINE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

function autoEnrichStorageKey(dossierId: string): string {
  return `eu-dossier-auto-enrich:${dossierId}`;
}

function enrichCacheKey(dossierId: string): string {
  return `eu-dossier-enrich-cache:${dossierId}`;
}

function timelineCacheKey(dossierId: string, fingerprint: string): string {
  return `eu-dossier-timeline-cache:${dossierId}:${fingerprint}`;
}

function docsFingerprint(docs: Array<{ id: string; publishedAt: string }>): string {
  return docs
    .map((d) => `${d.id}:${d.publishedAt.slice(0, 10)}`)
    .sort()
    .join("|");
}

interface CachedEnrichPayload {
  at: number;
  fingerprint: string;
  attempts: EnrichAttempt[];
  fetched: number;
  linked: number;
  sources: string[];
}

function enrichFingerprint(dossier: LegislativeDossier, seedIds: string[]): string {
  return [
    dossier.procedureId ?? "",
    dossier.comNumber ?? "",
    dossier.celexNumber ?? "",
    seedIds.slice().sort().join(","),
  ].join("|");
}

function readEnrichCache(dossierId: string): CachedEnrichPayload | null {
  try {
    const raw = sessionStorage.getItem(enrichCacheKey(dossierId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEnrichPayload;
    if (!parsed?.at || Date.now() - parsed.at > ENRICH_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeEnrichCache(dossierId: string, payload: CachedEnrichPayload): void {
  try {
    sessionStorage.setItem(enrichCacheKey(dossierId), JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
}

function MetaRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
        <p className="text-sm text-slate-800">{value}</p>
      </div>
    </div>
  );
}

function DossierTimeline({
  events,
  aiUsed,
  onOpenDocument,
}: {
  events: DossierTimelineEvent[];
  aiUsed?: boolean;
  onOpenDocument?: (documentId: string) => void;
}) {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Nog geen tijdlijngebeurtenissen — koppel documenten via sync of &apos;Bronnen ophalen&apos;.
      </p>
    );
  }
  return (
    <>
      {aiUsed && (
        <p className="mb-3 text-xs text-indigo-700">
          Tijdlijn verrijkt met AI-classificatie — elke stap verwijst naar een officieel document.
        </p>
      )}
      <ol className="relative space-y-5 border-l border-slate-200 pl-5">
        {sorted.map((event) => (
          <li key={event.id} className="relative">
            <span className="absolute -left-[1.61rem] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-indigo-600" />
            <p className="text-xs font-medium uppercase tracking-wide text-indigo-700">
              {format(parseISO(event.date), "d MMMM yyyy", { locale: nl })}
            </p>
            <p className="mt-0.5 text-sm font-medium text-slate-900">{event.description}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {event.institution && (
                <span>{institutionDisplayLabel(event.institution) ?? event.institution}</span>
              )}
              {event.institution && <span className="mx-1.5">·</span>}
              <a
                href={event.officialSourceUrl ?? event.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
              >
                Officiële bron
                <ExternalLink className="h-3 w-3" />
              </a>
              {event.documentId && onOpenDocument && (
                <>
                  <span className="mx-1.5">·</span>
                  <button
                    type="button"
                    className="text-indigo-700 hover:underline"
                    onClick={() => onOpenDocument(event.documentId!)}
                  >
                    Lees in dossier
                  </button>
                </>
              )}
            </p>
          </li>
        ))}
      </ol>
    </>
  );
}


export function EuDossierDetailView({ id }: { id: string }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const dossier = useMemo(
    () => getEuDossierById(id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, refreshKey],
  );
  const linkedDocuments = useMemo(
    () => (dossier ? getDocumentsForDossier(dossier.id) : []),
    [dossier, refreshKey],
  );

  const ruleTimeline = useMemo(() => {
    if (!dossier) return [];
    return buildTimelineFromDocuments(dossier, linkedDocuments);
  }, [dossier, linkedDocuments]);

  const [timelineEvents, setTimelineEvents] = useState<DossierTimelineEvent[]>([]);
  const [timelineAiUsed, setTimelineAiUsed] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState<string | null>(null);
  const [enrichAttempts, setEnrichAttempts] = useState<EnrichAttempt[] | null>(null);
  const [enrichTried, setEnrichTried] = useState(false);

  useEffect(() => {
    setTimelineEvents(ruleTimeline);
    setTimelineAiUsed(false);
  }, [ruleTimeline]);

  // Restore last enrich attempt log without re-running the hunt.
  useEffect(() => {
    if (!dossier) return;
    const cached = readEnrichCache(dossier.id);
    if (cached?.attempts?.length) {
      setEnrichAttempts(cached.attempts);
      setEnrichTried(true);
    }
  }, [dossier?.id]);

  useEffect(() => {
    if (!dossier || linkedDocuments.length === 0) return;

    const fingerprint = docsFingerprint(linkedDocuments);
    try {
      const cachedRaw = sessionStorage.getItem(timelineCacheKey(dossier.id, fingerprint));
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as {
          at: number;
          events: DossierTimelineEvent[];
          aiUsed?: boolean;
        };
        if (
          cached?.at &&
          Date.now() - cached.at < TIMELINE_CACHE_TTL_MS &&
          cached.events?.length
        ) {
          setTimelineEvents(cached.events);
          setTimelineAiUsed(Boolean(cached.aiUsed));
          return;
        }
      }
    } catch {
      // continue to live AI enrich
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/eu/timeline/enrich", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dossierId: dossier.id,
            dossierTitle: getDossierDisplayTitle(dossier),
            documents: linkedDocuments.map((doc) => ({
              id: doc.id,
              title: doc.title,
              titleNl: doc.titleNl ?? null,
              titleEn: doc.titleEn ?? null,
              documentType: String(doc.documentType),
              publishedAt: doc.publishedAt,
              sourceUrl: doc.sourceUrl,
              organisation: doc.organisation ?? null,
              legislativeStage: doc.legislativeStage ?? null,
              celexNumber: doc.celexNumber ?? null,
              procedureId: doc.procedureId ?? null,
            })),
          }),
        });
        const data = (await response.json()) as {
          ok?: boolean;
          events?: DossierTimelineEvent[];
          aiUsed?: boolean;
        };
        if (!cancelled && data.ok && data.events && data.events.length > 0) {
          setTimelineEvents(data.events);
          setTimelineAiUsed(Boolean(data.aiUsed));
          try {
            sessionStorage.setItem(
              timelineCacheKey(dossier.id, fingerprint),
              JSON.stringify({
                at: Date.now(),
                events: data.events,
                aiUsed: Boolean(data.aiUsed),
              }),
            );
          } catch {
            // ignore
          }
        }
      } catch {
        // Rule-based timeline already shown
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dossier, linkedDocuments]);

  const relatedDossiers = useMemo(() => {
    if (!dossier) return [];
    return findRelatedDossiers(dossier, getEuDossiers());
  }, [dossier, refreshKey]);

  const [monitorOpen, setMonitorOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState("");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [readingDocId, setReadingDocId] = useState<string | null>(null);
  const lists = useMemo(() => listLists(), [listOpen]);

  useEffect(() => {
    // Keep reading selection inside this dossier; prefer first linked doc.
    if (linkedDocuments.length === 0) {
      setReadingDocId(null);
      return;
    }
    setReadingDocId((current) => {
      if (current && linkedDocuments.some((d) => d.id === current)) return current;
      return linkedDocuments[0]!.id;
    });
  }, [linkedDocuments]);

  const readingDocument = useMemo(
    () => linkedDocuments.find((d) => d.id === readingDocId) ?? null,
    [linkedDocuments, readingDocId],
  );

  const openDocumentInDossier = useCallback((documentId: string) => {
    setReadingDocId(documentId);
    // Scroll reader into view after paint.
    window.requestAnimationFrame(() => {
      document.getElementById("dossier-document-reader")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);

  const effectiveProcedureType = useMemo(
    () => (dossier ? inferProcedureTypeFromDossier(dossier, linkedDocuments) : null),
    [dossier, linkedDocuments],
  );

  const phaseGroups = useMemo(
    () => groupDocumentsByPhase(linkedDocuments, effectiveProcedureType),
    [linkedDocuments, effectiveProcedureType],
  );

  const filledPhaseCount = phaseGroups.filter((g) => g.documents.length > 0).length;
  const isThinDossier =
    linkedDocuments.length < 3 ||
    !dossier?.celexNumber ||
    filledPhaseCount <= 1;

  const handleEnrichDossier = useCallback(async (opts?: { silentEmpty?: boolean; force?: boolean }) => {
    if (!dossier || enriching) return;

    const seedEpIdentifiers = getDocumentsForDossier(dossier.id)
      .filter((d) => d.source === "ep_open_data")
      .flatMap((d) => [d.externalId, d.epDocumentNumber].filter(Boolean) as string[]);
    const fingerprint = enrichFingerprint(dossier, seedEpIdentifiers);

    if (!opts?.force) {
      const cached = readEnrichCache(dossier.id);
      if (cached && cached.fingerprint === fingerprint) {
        setEnrichAttempts(cached.attempts);
        setEnrichTried(true);
        if (!opts?.silentEmpty) {
          toast.message("Vorige bronnenzoektocht hergebruikt (cache). Klik opnieuw met vernieuwen indien nodig.");
        }
        return;
      }
    }

    setEnriching(true);
    setEnrichProgress(ENRICH_PROGRESS_STEPS[0]!);
    setEnrichTried(true);

    let stepIndex = 0;
    const progressTimer = window.setInterval(() => {
      stepIndex = Math.min(stepIndex + 1, ENRICH_PROGRESS_STEPS.length - 1);
      setEnrichProgress(ENRICH_PROGRESS_STEPS[stepIndex]!);
    }, 1800);

    try {
      const response = await fetch("/api/eu/dossier/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dossierId: dossier.id,
          celexNumber: dossier.celexNumber,
          comNumber: dossier.comNumber,
          procedureId: dossier.procedureId,
          title: dossier.titleNl ?? dossier.title,
          titleEn: dossier.titleEn,
          committee: dossier.responsibleCommittee,
          seedEpIdentifiers,
          existingDocuments: getEuDocuments(),
          existingDossiers: getEuDossiers(),
          persist: true,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        documents?: Parameters<typeof upsertEuDocuments>[0];
        dossier?: LegislativeDossier;
        fetched?: number;
        linked?: number;
        sources?: string[];
        attempts?: EnrichAttempt[];
        linkedFromCatalog?: number;
      };
      if (!data.ok) {
        throw new Error(data.error ?? "Bronnen ophalen mislukt");
      }
      if (data.documents?.length) {
        upsertEuDocuments(data.documents);
      }
      if (data.dossier) {
        upsertEuDossiers([data.dossier]);
      } else {
        refreshEuDossiers();
      }
      setEnrichAttempts(data.attempts ?? null);
      writeEnrichCache(dossier.id, {
        at: Date.now(),
        fingerprint,
        attempts: data.attempts ?? [],
        fetched: data.fetched ?? 0,
        linked: data.linked ?? 0,
        sources: data.sources ?? [],
      });
      setRefreshKey((k) => k + 1);
      try {
        sessionStorage.setItem(autoEnrichStorageKey(dossier.id), "1");
      } catch {
        // ignore storage failures
      }

      const sourceHint = data.sources?.length ? ` (${data.sources.join(", ")})` : "";
      if (data.fetched) {
        toast.success(
          `${data.fetched} bron(nen) gevonden, ${data.linked ?? 0} gekoppeld${sourceHint}`,
        );
      } else if (!opts?.silentEmpty) {
        toast.message("Geen extra officiële bronnen gevonden voor dit dossier.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bronnen ophalen mislukt");
    } finally {
      window.clearInterval(progressTimer);
      setEnrichProgress(null);
      setEnriching(false);
    }
  }, [dossier, enriching]);

  // Auto-run enrichment once for thin dossiers (empty phases / few docs).
  // Skip when a fresh cache exists so reopen stays instant.
  useEffect(() => {
    if (!dossier || !isThinDossier || enriching || enrichTried) return;
    let alreadyTried = false;
    try {
      alreadyTried = sessionStorage.getItem(autoEnrichStorageKey(dossier.id)) === "1";
    } catch {
      alreadyTried = false;
    }
    const cached = readEnrichCache(dossier.id);
    if (cached) {
      setEnrichAttempts(cached.attempts);
      setEnrichTried(true);
      return;
    }
    if (alreadyTried) {
      setEnrichTried(true);
      return;
    }
    void handleEnrichDossier({ silentEmpty: true });
  }, [dossier, isThinDossier, enriching, enrichTried, handleEnrichDossier]);

  if (!dossier) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <FileQuestion className="h-10 w-10 text-slate-400" />
        <h1 className="text-lg font-semibold text-slate-900">Dossier niet gevonden</h1>
        <p className="text-sm text-slate-500">
          Dit dossier is niet in de catalogus. Synchroniseer EU-bronnen opnieuw of open een dossier via het tabblad Dossiers.
        </p>
        <Button asChild variant="outline">
          <Link href="/monitoring/eu">
            <ArrowLeft className="h-4 w-4" />
            Terug naar Europese monitoring
          </Link>
        </Button>
      </div>
    );
  }

  const displayTitle = getDossierDisplayTitle(dossier);
  const subtitle = getDossierSubtitle(dossier);
  const intro = buildDossierIntro(dossier, linkedDocuments);

  function handleAddDocToList(documentId: string) {
    setSelectedDocId(documentId);
    setListOpen(true);
  }

  function confirmAddToList() {
    if (!selectedListId || !selectedDocId) {
      toast.error("Kies eerst een lijst");
      return;
    }
    const entry = addDocumentToList(selectedListId, selectedDocId);
    if (entry) {
      toast.success("Document toegevoegd aan lijst");
      setListOpen(false);
      setSelectedListId("");
      setSelectedDocId(null);
    } else {
      toast.error("Toevoegen aan lijst mislukt");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <Link href="/monitoring/eu" className="inline-flex w-fit items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" />
        Terug naar Europese monitoring
      </Link>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_340px]">
        <main className="min-w-0 space-y-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge className="gap-1 border-0 bg-indigo-600 text-white">
                <Globe2 className="h-3 w-3" />
                EU-dossier
              </Badge>
              <Badge variant="secondary" className="border-0 bg-blue-50 font-medium text-blue-700">
                {EU_STATUS_LABELS[dossier.status]}
              </Badge>
              <Badge variant="outline" className="border-slate-200 font-normal text-slate-600">
                {LEGISLATIVE_STAGE_LABELS[dossier.currentStage]}
              </Badge>
              {dossier.procedureId !== "onbekend" && (
                <span className="font-mono">{dossier.procedureId}</span>
              )}
            </div>
            <h1 className="text-xl font-semibold leading-snug text-slate-900 lg:text-2xl">{displayTitle}</h1>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              {dossier.comNumber && <span>COM: <span className="font-mono text-slate-700">{dossier.comNumber}</span></span>}
              {dossier.celexNumber && <span>CELEX: <span className="font-mono text-slate-700">{dossier.celexNumber}</span></span>}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Wat is dit dossier?</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-700">{intro}</p>
            </div>

            {isThinDossier && (
              <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-amber-950">Weinige officiële bronnen gekoppeld</p>
                  <p className="mt-0.5 text-xs text-amber-800/90">
                    {enriching
                      ? enrichProgress ?? "Officiële bronnen ophalen…"
                      : enrichTried
                        ? "Vorige zoektocht staat hieronder. Opnieuw ophalen forceert een verse API-ronde (resultaten worden 12u gecached)."
                        : "Haalt Cellar, EUR-Lex, Have Your Say en EP parallel op. Alleen echte bronnen — geen verzonnen documenten."}
                  </p>
                </div>
                <Button
                  size="sm"
                  className="shrink-0 bg-amber-700 hover:bg-amber-800"
                  onClick={() => void handleEnrichDossier({ force: true })}
                  disabled={enriching}
                >
                  {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  Bronnen ophalen
                </Button>
              </div>
            )}

            {enriching && enrichProgress && !isThinDossier && (
              <p className="flex items-center gap-2 text-xs text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {enrichProgress}
              </p>
            )}

            {enrichAttempts && enrichAttempts.length > 0 && !enriching && (
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Laatste bronnenzoektocht
                </p>
                <ul className="mt-2 space-y-1">
                  {enrichAttempts.map((attempt) => (
                    <li key={attempt.source} className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600">
                      <span className="font-medium text-slate-800">{attempt.source}</span>
                      <span
                        className={cn(
                          attempt.status === "ok" && "text-emerald-700",
                          attempt.status === "empty" && "text-slate-400",
                          attempt.status === "error" && "text-rose-600",
                          attempt.status === "skipped" && "text-slate-400",
                        )}
                      >
                        {attempt.status === "ok" && `${attempt.fetched} gevonden`}
                        {attempt.status === "empty" && "niets gevonden"}
                        {attempt.status === "error" && "fout"}
                        {attempt.status === "skipped" && "overgeslagen"}
                      </span>
                      {attempt.detail && (
                        <span className="truncate text-slate-400">{attempt.detail}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700" onClick={() => setMonitorOpen(true)}>
                <BookmarkPlus className="h-3.5 w-3.5" />
                Monitor opslaan
              </Button>
              <Button
                size="sm"
                variant={isThinDossier ? "outline" : "default"}
                className={cn(!isThinDossier && "bg-indigo-600 hover:bg-indigo-700")}
                onClick={() => void handleEnrichDossier({ force: true })}
                disabled={enriching}
              >
                {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Bronnen ophalen
              </Button>
              {dossier.officialSourceUrls[0] && (
                <Button asChild size="sm" variant="outline">
                  <a href={dossier.officialSourceUrls[0]} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Officiële bron
                  </a>
                </Button>
              )}
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Tijdlijn</CardTitle>
            </CardHeader>
            <CardContent>
              <DossierTimeline
                events={timelineEvents}
                aiUsed={timelineAiUsed}
                onOpenDocument={openDocumentInDossier}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Link2 className="h-4 w-4" />
                Verbonden dossiers
                {relatedDossiers.length > 0 && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600">
                    {relatedDossiers.length}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {relatedDossiers.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Nog geen verbonden dossiers gevonden (zelfde procedure, COM of CELEX).
                  Synchroniseer of verrijk om meer koppelingen te tonen.
                </p>
              ) : (
                <div className="space-y-1">
                  {relatedDossiers.map(({ dossier: related, reason }) => (
                    <Link
                      key={related.id}
                      href={`/monitoring/eu/dossiers/${related.id}`}
                      className="block rounded-lg border border-transparent px-3 py-2.5 hover:border-indigo-100 hover:bg-indigo-50/60"
                    >
                      <p className="text-sm font-medium text-slate-800">
                        {getDossierDisplayTitle(related)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        <span className="font-medium text-indigo-700">{reason}</span>
                        {related.procedureId !== "onbekend" && (
                          <>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="font-mono">{related.procedureId}</span>
                          </>
                        )}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-4 w-4" />
                Documenten in dit dossier ({linkedDocuments.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {linkedDocuments.length === 0 ? (
                <div className="space-y-2 text-sm text-slate-500">
                  <p>Nog geen documenten gekoppeld aan dit dossier.</p>
                  <Button size="sm" variant="outline" onClick={() => void handleEnrichDossier({ force: true })} disabled={enriching}>
                    {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Bronnen ophalen via CELEX/COM/procedure
                  </Button>
                </div>
              ) : (
                <>
                  {phaseGroups.map((phase) => (
                    <section key={phase.key}>
                      <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400">
                        {phase.label}
                      </h3>
                      {phase.documents.length === 0 ? (
                        <p className="mt-1.5 text-sm text-slate-400">
                          {emptyPhaseMessage({
                            applicable: phase.applicable,
                            enrichTried,
                            missingIdentifiers: !dossier.comNumber && !dossier.celexNumber,
                          })}
                        </p>
                      ) : (
                        <div className="mt-1.5 space-y-0.5">
                          {phase.documents.map((doc) => {
                            const active = doc.id === readingDocId;
                            return (
                              <div
                                key={doc.id}
                                className={cn(
                                  "flex items-start justify-between gap-2 rounded-lg px-2 py-2",
                                  active ? "bg-indigo-50 ring-1 ring-indigo-200" : "hover:bg-slate-50",
                                )}
                              >
                                <button
                                  type="button"
                                  className="min-w-0 flex-1 text-left"
                                  onClick={() => openDocumentInDossier(doc.id)}
                                >
                                  <p className="line-clamp-2 text-sm font-medium text-slate-800">
                                    {euDocumentDisplayTitle(doc)}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    {EU_DOCUMENT_TYPE_LABELS[doc.documentType as EuDocumentType] ?? doc.documentType}
                                    <span className="mx-1 text-slate-300">·</span>
                                    {format(parseISO(doc.publishedAt), "d MMM yyyy", { locale: nl })}
                                    {active && (
                                      <>
                                        <span className="mx-1 text-slate-300">·</span>
                                        <span className="font-medium text-indigo-700">Wordt gelezen</span>
                                      </>
                                    )}
                                  </p>
                                </button>
                                <Button size="sm" variant="ghost" className="h-7 shrink-0" onClick={() => handleAddDocToList(doc.id)}>
                                  <ListPlus className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  ))}

                  {readingDocument && (
                    <div
                      id="dossier-document-reader"
                      className="scroll-mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                            Lees in dossier
                          </p>
                          <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                            {euDocumentDisplayTitle(readingDocument)}
                          </h3>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button asChild size="sm" variant="outline">
                            <a
                              href={readingDocument.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Bron openen
                            </a>
                          </Button>
                          <Button asChild size="sm" variant="ghost">
                            <Link href={`/documents/${readingDocument.id}?from=eu-search`}>
                              Volledige documentpagina
                            </Link>
                          </Button>
                        </div>
                      </div>
                      <DocumentReader
                        document={readingDocument}
                        preferPdf={false}
                        onDocumentUpdated={() => setRefreshKey((k) => k + 1)}
                      />
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </main>

        <aside className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Dossiergegevens</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <MetaRow
                icon={<Hash className="h-4 w-4" />}
                label="Proceduretype"
                value={
                  PROCEDURE_TYPE_LABELS[
                    effectiveProcedureType ?? dossier.procedureType
                  ]
                }
              />
              <MetaRow icon={<Hash className="h-4 w-4" />} label="Wetgevingsfase" value={LEGISLATIVE_STAGE_LABELS[dossier.currentStage]} />
              <MetaRow icon={<Hash className="h-4 w-4" />} label="COM-nummer" value={dossier.comNumber} />
              <MetaRow icon={<Hash className="h-4 w-4" />} label="CELEX-nummer" value={dossier.celexNumber} />
              <MetaRow icon={<Users className="h-4 w-4" />} label="Instellingen" value={dossier.institutions.join(", ")} />
              {dossier.responsibleCommittee && (
                <MetaRow
                  icon={<Users className="h-4 w-4" />}
                  label="Commissie EP"
                  value={`${dossier.responsibleCommittee} — ${EP_COMMITTEE_NAMES[dossier.responsibleCommittee]}`}
                />
              )}
              <MetaRow icon={<Users className="h-4 w-4" />} label="Rapporteur" value={dossier.rapporteur} />
              {dossier.nextDeadline && (
                <MetaRow
                  icon={<Hash className="h-4 w-4" />}
                  label="Volgende deadline"
                  value={`${format(parseISO(dossier.nextDeadline), "d MMMM yyyy", { locale: nl })}${
                    dossier.nextDeadlineLabel ? ` · ${dossier.nextDeadlineLabel}` : ""
                  }`}
                />
              )}
            </CardContent>
          </Card>

          {dossier.officialSourceUrls.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Officiële bronlinks</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {dossier.officialSourceUrls.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "flex items-center gap-1.5 truncate rounded-lg px-2 py-1.5 text-xs text-indigo-700 hover:bg-indigo-50",
                    )}
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">{url}</span>
                  </a>
                ))}
              </CardContent>
            </Card>
          )}
        </aside>
      </div>

      <EuMonitorFormDialog
        open={monitorOpen}
        onOpenChange={setMonitorOpen}
        defaultQuery={`"${dossier.procedureId}" | ${displayTitle.split(" ").slice(0, 4).join(" ")}`}
      />

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Toevoegen aan lijst</DialogTitle>
          </DialogHeader>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {lists.map((list) => (
              <button
                key={list.id}
                type="button"
                onClick={() => setSelectedListId(list.id)}
                className={cn(
                  "flex w-full flex-col rounded-xl border px-3 py-2 text-left text-sm",
                  selectedListId === list.id ? "border-indigo-600 bg-indigo-50" : "border-slate-200 hover:bg-slate-50",
                )}
              >
                <span className="font-medium text-slate-900">{list.name}</span>
                <span className="text-xs text-slate-500">{list.documentCount} documenten</span>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setListOpen(false)}>
              Annuleren
            </Button>
            <Button type="button" onClick={confirmAddToList}>
              Toevoegen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
