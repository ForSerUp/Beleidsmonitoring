"use client";

import { useMemo, useState } from "react";
import {
  format,
  subDays,
  subMonths,
  subYears,
} from "date-fns";
import {
  Calendar,
  ChevronDown,
  Info,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  COMMITTEES,
  DEFAULT_CONTEXT_SCORE,
  DOCUMENT_TYPE_NOTES,
  DOCUMENT_TYPES,
  ORGANISATIONS,
  POLITICAL_PARTIES,
  POLITICIANS,
  TOPICS,
} from "@/lib/constants";
import type {
  DocumentType,
  Organisation,
  SearchResponse,
  Topic,
} from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type PeriodPreset = "7d" | "30d" | "3m" | "1y" | "custom";

const PERIOD_OPTIONS: Array<{ id: PeriodPreset; label: string }> = [
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "3m", label: "3m" },
  { id: "1y", label: "1y" },
  { id: "custom", label: "Aangepast" },
];

function toDateInputValue(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function FilterSection({
  title,
  defaultOpen = false,
  count,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  count?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b border-slate-100">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <span className="flex items-center gap-2">
            {title}
            {typeof count === "number" && count > 0 && (
              <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                {count}
              </span>
            )}
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-slate-400 transition-transform",
              open && "rotate-180",
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function FilterSidebar({
  facetCounts,
  className,
}: {
  facetCounts?: SearchResponse["facetCounts"];
  className?: string;
}) {
  const dateFrom = useDashboardStore((s) => s.dateFrom);
  const dateTo = useDashboardStore((s) => s.dateTo);
  const minimumContextScore = useDashboardStore((s) => s.minimumContextScore);
  const organisations = useDashboardStore((s) => s.organisations);
  const documentTypes = useDashboardStore((s) => s.documentTypes);
  const topics = useDashboardStore((s) => s.topics);
  const politicalParties = useDashboardStore((s) => s.politicalParties);
  const politicians = useDashboardStore((s) => s.politicians);
  const committees = useDashboardStore((s) => s.committees);
  const filtersOpen = useDashboardStore((s) => s.filtersOpen);
  const setDateRange = useDashboardStore((s) => s.setDateRange);
  const setMinimumContextScore = useDashboardStore((s) => s.setMinimumContextScore);
  const toggleOrganisation = useDashboardStore((s) => s.toggleOrganisation);
  const toggleDocumentType = useDashboardStore((s) => s.toggleDocumentType);
  const toggleTopic = useDashboardStore((s) => s.toggleTopic);
  const togglePoliticalParty = useDashboardStore((s) => s.togglePoliticalParty);
  const togglePolitician = useDashboardStore((s) => s.togglePolitician);
  const toggleCommittee = useDashboardStore((s) => s.toggleCommittee);
  const removeOrganisation = useDashboardStore((s) => s.removeOrganisation);
  const removeDocumentType = useDashboardStore((s) => s.removeDocumentType);
  const removeTopic = useDashboardStore((s) => s.removeTopic);
  const resetFilters = useDashboardStore((s) => s.resetFilters);
  const setFiltersOpen = useDashboardStore((s) => s.setFiltersOpen);

  const [orgSearch, setOrgSearch] = useState("");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("custom");

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return ORGANISATIONS;
    return ORGANISATIONS.filter((org) => org.toLowerCase().includes(q));
  }, [orgSearch]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> =
      [];

    if (dateFrom || dateTo) {
      chips.push({
        key: "period",
        label: `${dateFrom} – ${dateTo}`,
        onRemove: () => {
          const today = new Date();
          setDateRange(
            toDateInputValue(subYears(today, 1)),
            toDateInputValue(today),
          );
          setPeriodPreset("1y");
        },
      });
    }

    if (minimumContextScore !== DEFAULT_CONTEXT_SCORE) {
      chips.push({
        key: "score",
        label: `Context ≥ ${minimumContextScore}`,
        onRemove: () => setMinimumContextScore(DEFAULT_CONTEXT_SCORE),
      });
    }

    for (const org of organisations) {
      chips.push({
        key: `org-${org}`,
        label: org,
        onRemove: () => removeOrganisation(org),
      });
    }
    for (const type of documentTypes) {
      chips.push({
        key: `type-${type}`,
        label: type,
        onRemove: () => removeDocumentType(type),
      });
    }
    for (const topic of topics) {
      chips.push({
        key: `topic-${topic}`,
        label: topic,
        onRemove: () => removeTopic(topic),
      });
    }
    for (const party of politicalParties) {
      chips.push({
        key: `party-${party}`,
        label: party,
        onRemove: () => togglePoliticalParty(party),
      });
    }
    for (const person of politicians) {
      chips.push({
        key: `pol-${person}`,
        label: person,
        onRemove: () => togglePolitician(person),
      });
    }
    for (const committee of committees) {
      chips.push({
        key: `com-${committee}`,
        label: committee,
        onRemove: () => toggleCommittee(committee),
      });
    }

    return chips;
  }, [
    committees,
    dateFrom,
    dateTo,
    documentTypes,
    minimumContextScore,
    organisations,
    politicalParties,
    politicians,
    removeDocumentType,
    removeOrganisation,
    removeTopic,
    setDateRange,
    setMinimumContextScore,
    topics,
    toggleCommittee,
    togglePoliticalParty,
    togglePolitician,
  ]);

  function applyPeriod(preset: PeriodPreset) {
    setPeriodPreset(preset);
    if (preset === "custom") return;
    const today = new Date();
    const to = toDateInputValue(today);
    let from: string;
    switch (preset) {
      case "7d":
        from = toDateInputValue(subDays(today, 7));
        break;
      case "30d":
        from = toDateInputValue(subDays(today, 30));
        break;
      case "3m":
        from = toDateInputValue(subMonths(today, 3));
        break;
      case "1y":
        from = toDateInputValue(subYears(today, 1));
        break;
    }
    setDateRange(from, to);
  }

  const content = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 lg:hidden">
        <h2 className="text-sm font-semibold text-slate-900">Filters</h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setFiltersOpen(false)}
          aria-label="Sluit filters"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-slate-200 px-3 py-3">
          <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <Calendar className="h-4 w-4 text-slate-500" />
            Periode
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="date-from" className="text-xs text-slate-500">
                Van
              </Label>
              <Input
                id="date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setPeriodPreset("custom");
                  setDateRange(e.target.value, dateTo);
                }}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="date-to" className="text-xs text-slate-500">
                Tot
              </Label>
              <Input
                id="date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setPeriodPreset("custom");
                  setDateRange(dateFrom, e.target.value);
                }}
                className="h-8 text-xs"
              />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PERIOD_OPTIONS.map((option) => (
              <Button
                key={option.id}
                type="button"
                size="sm"
                variant={periodPreset === option.id ? "default" : "outline"}
                className="h-7 px-2 text-xs"
                onClick={() => applyPeriod(option.id)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="border-b border-slate-200 px-3 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              Minimale contextmatch
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="text-slate-400 hover:text-slate-600"
                    aria-label="Uitleg contextmatch"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Percentage dat aangeeft hoe goed een document aansluit op uw
                  zoekopdracht (treffers in titel, samenvatting of tekst).
                  Standaard: {DEFAULT_CONTEXT_SCORE}.
                </TooltipContent>
              </Tooltip>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-sm font-medium tabular-nums text-blue-700">
                {minimumContextScore}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setMinimumContextScore(DEFAULT_CONTEXT_SCORE)}
                aria-label="Herstel standaardscore"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <Slider
            value={[minimumContextScore]}
            min={0}
            max={100}
            step={1}
            onValueChange={(value) => {
              const next = value[0];
              if (typeof next === "number") setMinimumContextScore(next);
            }}
          />
        </div>

        <FilterSection
          title="Organisatie (uitgever)"
          defaultOpen={false}
          count={organisations.length}
        >
          <p className="mb-2 text-xs leading-snug text-slate-500">
            Geen selectie = alle uitgevers. Aangevinkt = alleen documenten van
            die organisatie (ministerie, Kamer, of decentraal:
            Gemeente/Provincie/Waterschap).
          </p>
          <div className="mb-2 space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
                placeholder="Zoek binnen organisaties…"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 w-full text-xs"
              onClick={() => {
                for (const org of [...organisations]) {
                  removeOrganisation(org);
                }
              }}
            >
              Alle organisaties
            </Button>
          </div>
          <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {filteredOrgs.map((org) => {
              const checked = organisations.includes(org);
              const count = facetCounts?.organisations[org];
              return (
                <li key={org}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() =>
                        toggleOrganisation(org as Organisation)
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1 text-xs leading-snug text-slate-700">
                      {org}
                      {typeof count === "number" && (
                        <span className="ml-1 text-slate-400">({count})</span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection
          title="Documenttype"
          defaultOpen={false}
          count={documentTypes.length}
        >
          <p className="mb-2 text-xs leading-snug text-slate-500">
            Inclusief Wetgevingskalender (WGK) en Lokale regeling (CVDR).
            Internetconsultatie dekt alleen open consultaties.
          </p>
          <ul className="space-y-1.5">
            {DOCUMENT_TYPES.map((type) => {
              const checked = documentTypes.includes(type);
              const count = facetCounts?.documentTypes[type] ?? 0;
              const note = DOCUMENT_TYPE_NOTES[type];
              return (
                <li key={type}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() =>
                        toggleDocumentType(type as DocumentType)
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1 text-xs text-slate-700">
                      {type}
                      {note && (
                        <span className="mt-0.5 block text-[10px] leading-snug text-slate-400">
                          {note}
                        </span>
                      )}
                    </span>
                    <span className="text-xs tabular-nums text-slate-400">
                      {count}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection title="Brondekking (NL)" defaultOpen={false}>
          <ul className="space-y-2 text-[11px] leading-snug text-slate-500">
            <li>
              <span className="font-medium text-slate-700">Eerste Kamer / Rijk</span>
              {" — "}afgeleid via KOOP (geen eigen document-API/RSS).
            </li>
            <li>
              <span className="font-medium text-slate-700">Internetconsultatie</span>
              {" — "}alleen open consultaties; gesloten historiek volgt later.
            </li>
            <li>
              <span className="font-medium text-slate-700">WGK / CVDR</span>
              {" — "}filterbaar via documenttypen Wetgevingskalender en Lokale
              regeling; org-filters Gemeente/Provincie/Waterschap voor CVDR.
            </li>
            <li>
              <span className="font-medium text-slate-700">ORI / lokale bekendmakingen</span>
              {" — "}Fase D (nog niet standaard ingeschakeld).
            </li>
          </ul>
        </FilterSection>

        <FilterSection title="Thema’s" defaultOpen={false} count={topics.length}>
          <ul className="space-y-1.5">
            {TOPICS.map((topic) => {
              const checked = topics.includes(topic);
              const count = facetCounts?.topics[topic];
              return (
                <li key={topic}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleTopic(topic as Topic)}
                    />
                    <span className="min-w-0 flex-1 text-xs capitalize text-slate-700">
                      {topic}
                      {typeof count === "number" && (
                        <span className="ml-1 text-slate-400">({count})</span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection
          title="Politieke partijen en personen"
          defaultOpen={false}
          count={
            politicalParties.length + politicians.length + committees.length
          }
        >
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Partijen
          </p>
          <ul className="mb-3 space-y-1.5">
            {POLITICAL_PARTIES.map((party) => (
              <li key={party}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={politicalParties.includes(party)}
                    onCheckedChange={() => togglePoliticalParty(party)}
                  />
                  <span className="text-xs text-slate-700">{party}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Personen
          </p>
          <ul className="mb-3 space-y-1.5">
            {POLITICIANS.map((person) => (
              <li key={person}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={politicians.includes(person)}
                    onCheckedChange={() => togglePolitician(person)}
                  />
                  <span className="text-xs text-slate-700">{person}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Commissies
          </p>
          <ul className="space-y-1.5">
            {COMMITTEES.map((committee) => (
              <li key={committee}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={committees.includes(committee)}
                    onCheckedChange={() => toggleCommittee(committee)}
                  />
                  <span className="text-xs text-slate-700">{committee}</span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>
      </div>

      {activeChips.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              Actieve filters
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => {
                resetFilters();
                setPeriodPreset("custom");
              }}
            >
              Alles wissen
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeChips.map((chip) => (
              <Badge
                key={chip.key}
                variant="secondary"
                className="max-w-full gap-1 pr-1"
              >
                <span className="truncate">{chip.label}</span>
                <button
                  type="button"
                  className="rounded p-0.5 hover:bg-slate-200"
                  onClick={chip.onRemove}
                  aria-label={`Verwijder filter ${chip.label}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          "hidden h-full min-h-0 flex-col overflow-hidden border-r border-slate-200 bg-white lg:flex",
          className,
        )}
      >
        {content}
      </aside>

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-full w-[min(100%,22rem)] flex-col overflow-hidden border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 lg:hidden",
          filtersOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-hidden={!filtersOpen}
      >
        {content}
      </aside>
    </>
  );
}
