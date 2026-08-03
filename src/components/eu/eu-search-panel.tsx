"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, CircleHelp, Search } from "lucide-react";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn, truncate } from "@/lib/utils";

const EU_SEARCH_HELP = {
  title: "Zoekhulp — Europese monitoring",
  items: [
    { title: "Exacte woordgroepen", body: 'Plaats frasen tussen dubbele aanhalingstekens, bijvoorbeeld "due diligence".' },
    { title: "OR", body: "Scheid alternatieven met | of OR. Een document matcht als minstens één term voorkomt." },
    { title: "AND", body: "Gebruik AND tussen termen om te eisen dat beide voorkomen, bijvoorbeeld CSDDD AND rapportage." },
    { title: "Wildcards", body: "Gebruik * aan het einde van een woord, bijvoorbeeld ontbossing*." },
    { title: "Uitsluiten", body: "Sluit termen uit met een minteken, bijvoorbeeld -consultatie." },
    {
      title: "Identifiers",
      body: "Procedure-ID's, COM- en CELEX-nummers geven een exacte match een zeer hoog gewicht, bijv. COM(2022) 71 final.",
    },
  ],
};

function countTerms(query: string): number {
  if (!query.trim()) return 0;
  const phrases = (query.match(/"[^"]+"/g) ?? []).length;
  const withoutPhrases = query.replace(/"[^"]+"/g, " ");
  const parts = withoutPhrases
    .split(/\|/g)
    .flatMap((part) => part.split(/\s+/))
    .map((part) => part.trim())
    .filter((part) => part && !/^(AND|OR)$/i.test(part));
  return phrases + parts.length;
}

export function EuSearchPanel({ className }: { className?: string }) {
  const query = useEuDashboardStore((s) => s.query);
  const setQuery = useEuDashboardStore((s) => s.setQuery);
  const setIsSearching = useEuDashboardStore((s) => s.setIsSearching);
  const [draft, setDraft] = useState(query);
  const [expanded, setExpanded] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    setDraft(query);
  }, [query]);

  const termCount = useMemo(() => countTerms(draft || query), [draft, query]);

  function runSearch() {
    setQuery(draft);
    setIsSearching(true);
    setExpanded(false);
    window.setTimeout(() => setIsSearching(false), 150);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter") return;
    if (event.shiftKey) return;
    event.preventDefault();
    runSearch();
  }

  return (
    <div className={cn("space-y-2", className)}>
      {!expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-white"
        >
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-slate-800">
              {query.trim() ? truncate(query.replace(/\s+/g, " "), 110) : "Typ een EU-zoekopdracht…"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {termCount > 0 ? `${termCount} zoektermen · klik om te bewerken` : "Klik om te zoeken"}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-medium text-slate-600 shadow-sm ring-1 ring-slate-200 group-hover:text-indigo-700">
            Bewerken
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      ) : (
        <div className="rounded-2xl border border-indigo-200 bg-white p-3 shadow-sm ring-1 ring-indigo-100">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">EU-zoekopdracht</p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-slate-500"
              onClick={() => setHelpOpen(true)}
              aria-label="Zoekhulp openen"
            >
              <CircleHelp className="h-4 w-4" />
            </Button>
          </div>
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            rows={3}
            autoFocus
            placeholder='Bijv. CSDDD | "due diligence" | ontbossing*'
            className="min-h-[4.5rem] resize-y border-slate-200 text-sm leading-relaxed"
            aria-label="EU-zoekopdracht"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">Enter om te zoeken · Shift+Enter voor nieuwe regel</p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(query);
                  setExpanded(false);
                }}
              >
                Annuleren
              </Button>
              <Button type="button" size="sm" className="bg-indigo-600 hover:bg-indigo-700" onClick={runSearch}>
                <Search className="h-3.5 w-3.5" />
                Zoeken
              </Button>
            </div>
          </div>
        </div>
      )}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{EU_SEARCH_HELP.title}</DialogTitle>
            <DialogDescription>
              Gebruik deze syntax om gerichter te zoeken in Europese wetgevingsdocumenten.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-3">
            {EU_SEARCH_HELP.items.map((item) => (
              <li key={item.title} className="rounded-xl bg-slate-50 p-3">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                <p className="mt-1 text-sm text-slate-600">{item.body}</p>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
