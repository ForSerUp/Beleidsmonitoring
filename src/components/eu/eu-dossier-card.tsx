"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { BookmarkPlus, FileText, Globe2, ListPlus } from "lucide-react";
import { toast } from "sonner";
import { addDocumentToList, listLists } from "@/lib/data/repository";
import {
  EP_COMMITTEE_NAMES,
  EU_STATUS_LABELS,
  LEGISLATIVE_STAGE_LABELS,
  PROCEDURE_TYPE_LABELS,
} from "@/lib/eu/constants";
import { getDocumentsForDossier } from "@/lib/eu/store";
import type { LegislativeDossier } from "@/lib/types";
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

export function EuDossierCard({
  dossier,
  onSaveMonitor,
}: {
  dossier: LegislativeDossier;
  onSaveMonitor: (dossier: LegislativeDossier) => void;
}) {
  const router = useRouter();
  const [listOpen, setListOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState("");
  const lists = useMemo(() => listLists(), [listOpen]);
  const linkedDocuments = useMemo(
    () => getDocumentsForDossier(dossier.id),
    [dossier.id],
  );

  const latestDevelopmentLabel = format(
    parseISO(dossier.latestDevelopmentDate),
    "d MMM yyyy",
    { locale: nl },
  );

  function handleAddToList() {
    if (!selectedListId) {
      toast.error("Kies eerst een lijst");
      return;
    }
    const mostRecent = linkedDocuments[0];
    if (!mostRecent) {
      toast.error("Dit dossier heeft nog geen gekoppelde documenten");
      return;
    }
    const entry = addDocumentToList(selectedListId, mostRecent.id);
    if (entry) {
      toast.success("Meest recente document van dit dossier toegevoegd aan lijst");
      setListOpen(false);
      setSelectedListId("");
    } else {
      toast.error("Toevoegen aan lijst mislukt");
    }
  }

  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white px-4 py-4 transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <Badge className="gap-1 border-0 bg-indigo-600 px-1.5 py-0 text-[10px] font-semibold text-white">
              <Globe2 className="h-2.5 w-2.5" />
              EU-dossier
            </Badge>
            <span className="font-mono">{dossier.procedureId}</span>
            <span className="text-slate-300">·</span>
            {PROCEDURE_TYPE_LABELS[dossier.procedureType]}
          </div>
          <h3 className="mt-1 text-[15px] font-semibold leading-snug text-slate-900">
            <button
              type="button"
              className="text-left hover:text-indigo-700"
              onClick={() => router.push(`/monitoring/eu/dossiers/${dossier.id}`)}
            >
              {dossier.titleNl ?? dossier.title}
            </button>
          </h3>
          {dossier.titleEn && dossier.titleEn !== (dossier.titleNl ?? dossier.title) && (
            <p className="mt-0.5 text-xs text-slate-500">{dossier.titleEn}</p>
          )}
        </div>
        <Badge variant="secondary" className="shrink-0 border-0 bg-blue-50 font-medium text-blue-700">
          {EU_STATUS_LABELS[dossier.status]}
        </Badge>
      </div>

      <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
        {dossier.summary}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-600 sm:grid-cols-3">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Wetgevingsfase</p>
          <p className="font-medium text-slate-800">{LEGISLATIVE_STAGE_LABELS[dossier.currentStage]}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Laatste ontwikkeling</p>
          <p className="font-medium text-slate-800">{latestDevelopmentLabel}</p>
        </div>
        {dossier.comNumber && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">COM-nummer</p>
            <p className="font-mono font-medium text-slate-800">{dossier.comNumber}</p>
          </div>
        )}
        {dossier.celexNumber && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">CELEX</p>
            <p className="font-mono font-medium text-slate-800">{dossier.celexNumber}</p>
          </div>
        )}
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Instellingen</p>
          <p className="font-medium text-slate-800">{dossier.institutions.join(", ")}</p>
        </div>
        {dossier.responsibleCommittee && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Commissie EP</p>
            <p className="font-medium text-slate-800" title={EP_COMMITTEE_NAMES[dossier.responsibleCommittee]}>
              {dossier.responsibleCommittee}
            </p>
          </div>
        )}
        {dossier.rapporteur && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Rapporteur</p>
            <p className="font-medium text-slate-800">{dossier.rapporteur}</p>
          </div>
        )}
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Gekoppelde documenten</p>
          <p className="font-medium text-slate-800">{dossier.linkedDocumentIds.length}</p>
        </div>
        {dossier.nextDeadline && (
          <div className={cn(dossier.linkedDocumentIds.length === 0 && "col-span-2")}>
            <p className="text-[10px] uppercase tracking-wide text-slate-400">Volgende deadline</p>
            <p className="font-medium text-amber-700">
              {format(parseISO(dossier.nextDeadline), "d MMM yyyy", { locale: nl })}
              {dossier.nextDeadlineLabel ? ` · ${dossier.nextDeadlineLabel}` : ""}
            </p>
          </div>
        )}
      </div>

      {dossier.policyAreas.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {dossier.policyAreas.slice(0, 4).map((area) => (
            <Badge key={area} variant="secondary" className="border-0 bg-slate-100 font-normal capitalize text-slate-600">
              {area}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2.5">
        <Button
          type="button"
          size="sm"
          className="h-8 bg-indigo-600 text-white hover:bg-indigo-700"
          onClick={() => router.push(`/monitoring/eu/dossiers/${dossier.id}`)}
        >
          <FileText className="h-3.5 w-3.5" />
          Dossier bekijken
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => onSaveMonitor(dossier)}>
          <BookmarkPlus className="h-3.5 w-3.5" />
          Monitor opslaan
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setListOpen(true)}>
          <ListPlus className="h-3.5 w-3.5" />
          Lijst
        </Button>
      </div>

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Toevoegen aan lijst</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-500">
            Lijsten bevatten documenten. Het meest recente document van dit dossier wordt toegevoegd.
          </p>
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
