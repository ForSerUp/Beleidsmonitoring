"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ExternalLink,
  EyeOff,
  FileStack,
  Globe2,
  ListPlus,
  MoreHorizontal,
  Share2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { toast } from "sonner";
import { addDocumentToList, listLists, submitFeedback } from "@/lib/data/repository";
import {
  EU_DOCUMENT_TYPE_LABELS,
  EU_SOURCE_LABELS,
  EU_STATUS_LABELS,
  LEGISLATIVE_STAGE_LABELS,
} from "@/lib/eu/constants";
import { isInternalSigTitle } from "@/lib/sources/eu/cellar-sparql";
import {
  isEpReferenceTitle,
  resolveEpSourceUrl,
} from "@/lib/sources/eu/ep-open-data-client";
import { markEuDocumentHidden, markEuDocumentRead } from "@/lib/eu/store";
import type { EuDocumentType, EuropeanSource, SearchResult } from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function ContextScore({ score }: { score: number }) {
  const tone =
    score >= 70
      ? "text-emerald-700 bg-emerald-50"
      : score >= 40
        ? "text-indigo-700 bg-indigo-50"
        : "text-amber-800 bg-amber-50";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-lg px-2 py-1 text-xs font-semibold tabular-nums",
        tone,
      )}
    >
      {score}%
    </span>
  );
}

export function EuResultCard({ result }: { result: SearchResult }) {
  const { document, contextScore, highlightedSnippet } = result;
  const router = useRouter();
  const markRead = useEuDashboardStore((s) => s.markRead);
  const markHidden = useEuDashboardStore((s) => s.markHidden);
  const readDocumentIds = useEuDashboardStore((s) => s.readDocumentIds);
  const selectedMonitorId = useEuDashboardStore((s) => s.selectedMonitorId);

  const [listOpen, setListOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string>("");
  const lists = useMemo(() => listLists(), [listOpen]);

  const isRead = document.isRead || readDocumentIds.includes(document.id);
  const sourceUrl =
    document.source === "ep_open_data" ||
    document.source === "ep_legislative_observatory"
      ? resolveEpSourceUrl({
          sourceUrl: document.sourceUrl,
          externalId: document.externalId,
          procedureId: document.procedureId,
          metadata: document.metadata,
        })
      : document.sourceUrl;
  const publishedLabel = format(parseISO(document.publishedAt), "d MMM yyyy", {
    locale: nl,
  });
  const typeLabel =
    EU_DOCUMENT_TYPE_LABELS[document.documentType as EuDocumentType] ??
    document.documentType;
  const sourceLabel =
    EU_SOURCE_LABELS[document.source as EuropeanSource] ?? document.source;
  const statusLabel = document.euStatus
    ? EU_STATUS_LABELS[document.euStatus]
    : null;
  const stageLabel = document.legislativeStage
    ? LEGISLATIVE_STAGE_LABELS[document.legislativeStage]
    : null;
  const secondaryTitleNl =
    document.titleNl &&
    document.titleNl !== document.title &&
    !isInternalSigTitle(document.titleNl) &&
    !isEpReferenceTitle(document.titleNl)
      ? document.titleNl
      : null;
  const secondaryTitleEn =
    document.titleEn &&
    document.titleEn !== document.title &&
    !isInternalSigTitle(document.titleEn) &&
    !isEpReferenceTitle(document.titleEn)
      ? document.titleEn
      : null;
  const referenceLabel =
    document.epDocumentNumber &&
    document.epDocumentNumber !== document.title &&
    !isEpReferenceTitle(document.title)
      ? document.epDocumentNumber
      : isEpReferenceTitle(document.title)
        ? document.epDocumentNumber ?? document.externalId
        : null;

  function openDocument() {
    markEuDocumentRead(document.id, true);
    markRead(document.id);
    router.push(`/documents/${document.id}?from=eu-search`);
  }

  function openDossier() {
    if (document.dossierId) {
      router.push(`/monitoring/eu/dossiers/${document.dossierId}`);
    }
  }

  /** Prefer readable dossier experience when the doc is linked to one. */
  function openPrimary() {
    markEuDocumentRead(document.id, true);
    markRead(document.id);
    if (document.dossierId) {
      router.push(`/monitoring/eu/dossiers/${document.dossierId}`);
      return;
    }
    router.push(`/documents/${document.id}?from=eu-search`);
  }

  function handleAddToList() {
    if (!selectedListId) {
      toast.error("Kies eerst een lijst");
      return;
    }
    const entry = addDocumentToList(selectedListId, document.id);
    if (entry) {
      toast.success("Document toegevoegd aan lijst");
      setListOpen(false);
      setSelectedListId("");
    } else {
      toast.error("Toevoegen aan lijst mislukt");
    }
  }

  return (
    <article
      className={cn(
        "rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 transition-colors hover:border-slate-300",
        isRead && "opacity-75",
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug text-slate-900">
            <button
              type="button"
              className="text-left hover:text-indigo-700 hover:underline"
              onClick={openPrimary}
            >
              {document.title}
            </button>
          </h3>
          {referenceLabel && (
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">{referenceLabel}</p>
          )}
          {(secondaryTitleNl || secondaryTitleEn) && (
            <p className="mt-0.5 text-xs text-slate-500">
              {secondaryTitleNl && <span>NL: {secondaryTitleNl}</span>}
              {secondaryTitleNl && secondaryTitleEn && (
                <span className="mx-1.5">·</span>
              )}
              {secondaryTitleEn && <span>EN: {secondaryTitleEn}</span>}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <Badge className="gap-1 border-0 bg-indigo-600 px-1.5 py-0 text-[10px] font-semibold text-white">
              <Globe2 className="h-2.5 w-2.5" />
              EU
            </Badge>
            {typeLabel}
            <span className="text-slate-300">·</span>
            {publishedLabel}
            <span className="text-slate-300">·</span>
            <span className="font-medium text-slate-700">{document.organisation}</span>
            {stageLabel && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-indigo-700">{stageLabel}</span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="text-slate-500">{sourceLabel}</span>
          </div>
        </div>
        <ContextScore score={contextScore} />
      </div>

      {highlightedSnippet ? (
        <div
          className="mt-2.5 line-clamp-3 text-sm leading-relaxed text-slate-600 [&_mark]:rounded-sm [&_mark]:bg-amber-100 [&_mark]:px-0.5 [&_mark]:text-slate-800"
          dangerouslySetInnerHTML={{ __html: highlightedSnippet }}
        />
      ) : (
        <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
          {document.summary}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
        {document.procedureId && (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono">{document.procedureId}</span>
        )}
        {document.comNumber && (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono">{document.comNumber}</span>
        )}
        {document.celexNumber && (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono">{document.celexNumber}</span>
        )}
        {statusLabel && (
          <Badge variant="secondary" className="border-0 bg-blue-50 font-medium text-blue-700">
            {statusLabel}
          </Badge>
        )}
      </div>

      {document.topics.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {document.topics.slice(0, 3).map((topic) => (
            <Badge key={topic} variant="secondary" className="border-0 bg-slate-100 font-normal capitalize text-slate-600">
              {topic}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center gap-1 border-t border-slate-100 pt-2.5">
        <Button type="button" size="sm" variant="ghost" className="h-8 text-slate-700" onClick={() => setListOpen(true)}>
          <ListPlus className="h-3.5 w-3.5" />
          Lijst
        </Button>
        {document.dossierId && (
          <Button type="button" size="sm" variant="ghost" className="h-8 text-slate-700" onClick={openDossier}>
            <FileStack className="h-3.5 w-3.5" />
            Dossier
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" className="h-8" asChild>
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
            Bron
          </a>
        </Button>
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Meer acties">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={openPrimary}>Openen</DropdownMenuItem>
            {document.dossierId && (
              <DropdownMenuItem onClick={openDocument}>Document openen</DropdownMenuItem>
            )}
            {document.dossierId && (
              <DropdownMenuItem onClick={openDossier}>Dossier bekijken</DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setListOpen(true)}>Toevoegen aan lijst</DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                markEuDocumentRead(document.id, true);
                markRead(document.id);
                toast.success("Gemarkeerd als gelezen");
              }}
            >
              Markeer als gelezen
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                markEuDocumentHidden(document.id, true);
                markHidden(document.id);
                toast.success("Document verborgen");
              }}
            >
              <EyeOff className="mr-2 h-4 w-4" />
              Verbergen
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                await navigator.clipboard.writeText(sourceUrl);
                toast.success("Bron-URL gekopieerd");
              }}
            >
              <Share2 className="mr-2 h-4 w-4" />
              Delen
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" />
                Officiële bron openen
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => submitFeedback(document.id, "relevant", null, selectedMonitorId)}>
              <ThumbsUp className="mr-2 h-4 w-4" />
              Relevant
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => submitFeedback(document.id, "not_relevant", null, selectedMonitorId)}
            >
              <ThumbsDown className="mr-2 h-4 w-4" />
              Niet relevant
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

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
                  selectedListId === list.id
                    ? "border-indigo-600 bg-indigo-50"
                    : "border-slate-200 hover:bg-slate-50",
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
            <Button type="button" onClick={handleAddToList}>
              Toevoegen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}
