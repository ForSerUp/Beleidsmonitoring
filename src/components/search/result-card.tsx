"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ExternalLink,
  EyeOff,
  ListPlus,
  MoreHorizontal,
  Share2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { toast } from "sonner";
import {
  addDocumentToList,
  listLists,
  markDocumentHidden,
  markDocumentRead,
  submitFeedback,
} from "@/lib/data/repository";
import type { SearchResult } from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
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
        ? "text-blue-700 bg-blue-50"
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

export function ResultCard({ result }: { result: SearchResult }) {
  const { document, contextScore, highlightedSnippet } = result;
  const router = useRouter();
  const markRead = useDashboardStore((s) => s.markRead);
  const markHidden = useDashboardStore((s) => s.markHidden);
  const readDocumentIds = useDashboardStore((s) => s.readDocumentIds);
  const selectedMonitorId = useDashboardStore((s) => s.selectedMonitorId);
  const query = useDashboardStore((s) => s.query);

  const [listOpen, setListOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string>("");
  const lists = useMemo(() => listLists(), [listOpen]);

  const isRead = document.isRead || readDocumentIds.includes(document.id);
  const publishedLabel = format(parseISO(document.publishedAt), "d MMM yyyy", {
    locale: nl,
  });

  function openDocument() {
    markDocumentRead(document.id, true);
    markRead(document.id);
    const params = new URLSearchParams({ from: "search" });
    if (query.trim()) params.set("q", query.trim());
    router.push(`/documents/${document.id}?${params.toString()}`);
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
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-slate-500">
            {document.documentType}
            <span className="mx-1.5 text-slate-300">·</span>
            {publishedLabel}
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-slate-600">{document.organisation}</span>
          </p>
          <h3 className="mt-1 text-[15px] font-semibold leading-snug text-slate-900">
            <button
              type="button"
              className="text-left hover:text-blue-700"
              onClick={openDocument}
            >
              {document.title}
            </button>
          </h3>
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

      {document.topics.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {document.topics.slice(0, 3).map((topic) => (
            <Badge
              key={topic}
              variant="secondary"
              className="border-0 bg-slate-100 font-normal capitalize text-slate-600"
            >
              {topic}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center gap-1 border-t border-slate-100 pt-2.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 text-slate-700"
          onClick={() => setListOpen(true)}
        >
          <ListPlus className="h-3.5 w-3.5" />
          Lijst
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-8" asChild>
          <a href={document.sourceUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
            Bron
          </a>
        </Button>
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label="Meer acties"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={openDocument}>Openen</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setListOpen(true)}>
              Toevoegen aan lijst
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                markDocumentRead(document.id, true);
                markRead(document.id);
                toast.success("Gemarkeerd als gelezen");
              }}
            >
              Markeer als gelezen
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                markDocumentHidden(document.id, true);
                markHidden(document.id);
                toast.success("Document verborgen");
              }}
            >
              <EyeOff className="mr-2 h-4 w-4" />
              Verbergen
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                await navigator.clipboard.writeText(document.sourceUrl);
                toast.success("Bron-URL gekopieerd");
              }}
            >
              <Share2 className="mr-2 h-4 w-4" />
              Delen
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                submitFeedback(document.id, "relevant", null, selectedMonitorId)
              }
            >
              <ThumbsUp className="mr-2 h-4 w-4" />
              Relevant
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                submitFeedback(
                  document.id,
                  "not_relevant",
                  null,
                  selectedMonitorId,
                )
              }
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
                    ? "border-blue-600 bg-blue-50"
                    : "border-slate-200 hover:bg-slate-50",
                )}
              >
                <span className="font-medium text-slate-900">{list.name}</span>
                <span className="text-xs text-slate-500">
                  {list.documentCount} documenten
                </span>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setListOpen(false)}
            >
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
