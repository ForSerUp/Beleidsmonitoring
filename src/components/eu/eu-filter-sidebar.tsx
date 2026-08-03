"use client";

import { useMemo, useState } from "react";
import { format, subDays, subMonths, subYears } from "date-fns";
import { Calendar, ChevronDown, Info, RotateCcw, X } from "lucide-react";
import {
  EP_COMMITTEES,
  EP_COMMITTEE_NAMES,
  EU_DOCUMENT_TYPE_LABELS,
  EU_DOCUMENT_TYPES,
  EU_POLICY_AREAS,
  EU_SOURCE_LABELS,
  EU_STATUSES,
  EU_STATUS_LABELS,
  EUROPEAN_INSTITUTIONS,
  EUROPEAN_SOURCES,
  LEGISLATIVE_STAGE_LABELS,
  LEGISLATIVE_STAGES,
  PROCEDURE_TYPE_LABELS,
  PROCEDURE_TYPES,
} from "@/lib/eu/constants";
import { EU_DEFAULT_CONTEXT_SCORE } from "@/lib/eu/constants";
import type { SearchResponse } from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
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
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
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

export function EuFilterSidebar({
  facetCounts,
  className,
}: {
  facetCounts?: SearchResponse["facetCounts"];
  className?: string;
}) {
  const dateFrom = useEuDashboardStore((s) => s.dateFrom);
  const dateTo = useEuDashboardStore((s) => s.dateTo);
  const minimumContextScore = useEuDashboardStore((s) => s.minimumContextScore);
  const institutions = useEuDashboardStore((s) => s.institutions);
  const documentTypes = useEuDashboardStore((s) => s.documentTypes);
  const policyAreas = useEuDashboardStore((s) => s.policyAreas);
  const euSources = useEuDashboardStore((s) => s.euSources);
  const legislativeStages = useEuDashboardStore((s) => s.legislativeStages);
  const procedureTypes = useEuDashboardStore((s) => s.procedureTypes);
  const euStatuses = useEuDashboardStore((s) => s.euStatuses);
  const committees = useEuDashboardStore((s) => s.committees);
  const filtersOpen = useEuDashboardStore((s) => s.filtersOpen);
  const setDateRange = useEuDashboardStore((s) => s.setDateRange);
  const setMinimumContextScore = useEuDashboardStore(
    (s) => s.setMinimumContextScore,
  );
  const toggleInstitution = useEuDashboardStore((s) => s.toggleInstitution);
  const toggleDocumentType = useEuDashboardStore((s) => s.toggleDocumentType);
  const togglePolicyArea = useEuDashboardStore((s) => s.togglePolicyArea);
  const toggleEuSource = useEuDashboardStore((s) => s.toggleEuSource);
  const toggleLegislativeStage = useEuDashboardStore(
    (s) => s.toggleLegislativeStage,
  );
  const toggleProcedureType = useEuDashboardStore((s) => s.toggleProcedureType);
  const toggleEuStatus = useEuDashboardStore((s) => s.toggleEuStatus);
  const toggleCommittee = useEuDashboardStore((s) => s.toggleCommittee);
  const removeInstitution = useEuDashboardStore((s) => s.removeInstitution);
  const removeDocumentType = useEuDashboardStore((s) => s.removeDocumentType);
  const removePolicyArea = useEuDashboardStore((s) => s.removePolicyArea);
  const removeEuSource = useEuDashboardStore((s) => s.removeEuSource);
  const removeLegislativeStage = useEuDashboardStore(
    (s) => s.removeLegislativeStage,
  );
  const removeProcedureType = useEuDashboardStore((s) => s.removeProcedureType);
  const removeEuStatus = useEuDashboardStore((s) => s.removeEuStatus);
  const resetFilters = useEuDashboardStore((s) => s.resetFilters);
  const setFiltersOpen = useEuDashboardStore((s) => s.setFiltersOpen);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("custom");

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
    if (minimumContextScore !== EU_DEFAULT_CONTEXT_SCORE) {
      chips.push({
        key: "score",
        label: `Context ≥ ${minimumContextScore}`,
        onRemove: () => setMinimumContextScore(EU_DEFAULT_CONTEXT_SCORE),
      });
    }
    for (const inst of institutions) {
      chips.push({ key: `inst-${inst}`, label: inst, onRemove: () => removeInstitution(inst) });
    }
    for (const src of euSources) {
      chips.push({
        key: `src-${src}`,
        label: EU_SOURCE_LABELS[src],
        onRemove: () => removeEuSource(src),
      });
    }
    for (const type of documentTypes) {
      chips.push({
        key: `type-${type}`,
        label: EU_DOCUMENT_TYPE_LABELS[type],
        onRemove: () => removeDocumentType(type),
      });
    }
    for (const stage of legislativeStages) {
      chips.push({
        key: `stage-${stage}`,
        label: LEGISLATIVE_STAGE_LABELS[stage],
        onRemove: () => removeLegislativeStage(stage),
      });
    }
    for (const proc of procedureTypes) {
      chips.push({
        key: `proc-${proc}`,
        label: PROCEDURE_TYPE_LABELS[proc],
        onRemove: () => removeProcedureType(proc),
      });
    }
    for (const status of euStatuses) {
      chips.push({
        key: `status-${status}`,
        label: EU_STATUS_LABELS[status],
        onRemove: () => removeEuStatus(status),
      });
    }
    for (const area of policyAreas) {
      chips.push({ key: `area-${area}`, label: area, onRemove: () => removePolicyArea(area) });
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
    euSources,
    euStatuses,
    institutions,
    legislativeStages,
    minimumContextScore,
    policyAreas,
    procedureTypes,
    removeDocumentType,
    removeEuSource,
    removeEuStatus,
    removeInstitution,
    removeLegislativeStage,
    removePolicyArea,
    removeProcedureType,
    setDateRange,
    setMinimumContextScore,
    toggleCommittee,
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
        <h2 className="text-sm font-semibold text-slate-900">EU-filters</h2>
        <Button variant="ghost" size="icon" onClick={() => setFiltersOpen(false)} aria-label="Sluit filters">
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
              <Label htmlFor="eu-date-from" className="text-xs text-slate-500">Van</Label>
              <Input
                id="eu-date-from"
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
              <Label htmlFor="eu-date-to" className="text-xs text-slate-500">Tot</Label>
              <Input
                id="eu-date-to"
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
                  <button type="button" className="text-slate-400 hover:text-slate-600" aria-label="Uitleg contextmatch">
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Percentage dat aangeeft hoe goed een document aansluit op uw
                  zoekopdracht en gekozen EU-filters. Standaard: {EU_DEFAULT_CONTEXT_SCORE}.
                </TooltipContent>
              </Tooltip>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-sm font-medium tabular-nums text-indigo-700">
                {minimumContextScore}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setMinimumContextScore(EU_DEFAULT_CONTEXT_SCORE)}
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

        <FilterSection title="Europese instelling" defaultOpen count={institutions.length}>
          <ul className="space-y-1.5">
            {EUROPEAN_INSTITUTIONS.map((inst) => {
              const checked = institutions.includes(inst);
              const count = facetCounts?.organisations[inst];
              return (
                <li key={inst}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox checked={checked} onCheckedChange={() => toggleInstitution(inst)} />
                    <span className="min-w-0 flex-1 text-xs leading-snug text-slate-700">
                      {inst}
                      {typeof count === "number" && <span className="ml-1 text-slate-400">({count})</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection title="Bron" count={euSources.length}>
          <ul className="space-y-1.5">
            {EUROPEAN_SOURCES.map((src) => (
              <li key={src}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox checked={euSources.includes(src)} onCheckedChange={() => toggleEuSource(src)} />
                  <span className="min-w-0 flex-1 text-xs leading-snug text-slate-700">
                    {EU_SOURCE_LABELS[src]}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>

        <FilterSection title="Wetgevingsfase" count={legislativeStages.length}>
          <ul className="space-y-1.5">
            {LEGISLATIVE_STAGES.map((stage) => (
              <li key={stage}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={legislativeStages.includes(stage)}
                    onCheckedChange={() => toggleLegislativeStage(stage)}
                  />
                  <span className="min-w-0 flex-1 text-xs text-slate-700">
                    {LEGISLATIVE_STAGE_LABELS[stage]}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>

        <FilterSection title="Documenttype" count={documentTypes.length}>
          <ul className="space-y-1.5">
            {EU_DOCUMENT_TYPES.map((type) => {
              const count = facetCounts?.documentTypes[type] ?? 0;
              return (
                <li key={type}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox checked={documentTypes.includes(type)} onCheckedChange={() => toggleDocumentType(type)} />
                    <span className="min-w-0 flex-1 text-xs text-slate-700">
                      {EU_DOCUMENT_TYPE_LABELS[type]}
                    </span>
                    <span className="text-xs tabular-nums text-slate-400">{count}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection title="Proceduretype" count={procedureTypes.length}>
          <ul className="space-y-1.5">
            {PROCEDURE_TYPES.map((proc) => (
              <li key={proc}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox checked={procedureTypes.includes(proc)} onCheckedChange={() => toggleProcedureType(proc)} />
                  <span className="min-w-0 flex-1 text-xs text-slate-700">
                    {PROCEDURE_TYPE_LABELS[proc]}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>

        <FilterSection title="Status" count={euStatuses.length}>
          <ul className="space-y-1.5">
            {EU_STATUSES.map((status) => (
              <li key={status}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox checked={euStatuses.includes(status)} onCheckedChange={() => toggleEuStatus(status)} />
                  <span className="min-w-0 flex-1 text-xs text-slate-700">
                    {EU_STATUS_LABELS[status]}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>

        <FilterSection title="Beleidsgebied" count={policyAreas.length}>
          <ul className="space-y-1.5">
            {EU_POLICY_AREAS.map((area) => {
              const count = facetCounts?.topics[area];
              return (
                <li key={area}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                    <Checkbox checked={policyAreas.includes(area)} onCheckedChange={() => togglePolicyArea(area)} />
                    <span className="min-w-0 flex-1 text-xs capitalize text-slate-700">
                      {area}
                      {typeof count === "number" && <span className="ml-1 text-slate-400">({count})</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </FilterSection>

        <FilterSection title="Europees Parlement (commissie)" count={committees.length}>
          <ul className="space-y-1.5">
            {EP_COMMITTEES.map((committee) => (
              <li key={committee}>
                <label className="flex cursor-pointer items-start gap-2 rounded-lg px-1 py-1 hover:bg-slate-50">
                  <Checkbox
                    checked={committees.includes(committee)}
                    onCheckedChange={() => toggleCommittee(committee)}
                    className="mt-0.5"
                  />
                  <span className="min-w-0 flex-1 text-xs leading-snug text-slate-700">
                    <span className="font-semibold">{committee}</span>
                    <span className="block text-slate-500">{EP_COMMITTEE_NAMES[committee]}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </FilterSection>
      </div>

      {activeChips.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Actieve filters</span>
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
              <Badge key={chip.key} variant="secondary" className="max-w-full gap-1 pr-1">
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
