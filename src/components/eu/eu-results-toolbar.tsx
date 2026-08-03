"use client";

import { BookmarkPlus } from "lucide-react";
import type { SortOption } from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { formatNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const SORT_LABELS: Record<SortOption, string> = {
  newest: "Nieuwste eerst",
  oldest: "Oudste eerst",
  context_score: "Hoogste match",
  matched_terms: "Meeste matches",
};

export function EuResultsToolbar({
  visible,
  total,
  catalogCount,
  onSaveMonitor,
}: {
  visible: number;
  total: number;
  catalogCount?: number;
  onSaveMonitor: () => void;
}) {
  const sort = useEuDashboardStore((s) => s.sort);
  const setSort = useEuDashboardStore((s) => s.setSort);

  const catalogHint =
    visible === 0 && catalogCount != null && catalogCount > 0 ? (
      <span className="text-slate-400"> · {formatNumber(catalogCount)} in catalogus</span>
    ) : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-500">
        {visible === total ? (
          <>
            <span className="font-semibold text-slate-900">
              {formatNumber(total)}
            </span>{" "}
            {total === 1 ? "resultaat" : "resultaten"}
          </>
        ) : (
          <>
            <span className="font-semibold text-slate-900">
              {formatNumber(visible)}
            </span>
            <span className="mx-1 text-slate-300">/</span>
            {formatNumber(total)} resultaten
          </>
        )}
        {catalogHint}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={sort} onValueChange={(value) => setSort(value as SortOption)}>
          <SelectTrigger className="h-8 w-[160px] border-slate-200 bg-white text-xs">
            <SelectValue placeholder="Sorteren" />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABELS) as SortOption[]).map((option) => (
              <SelectItem key={option} value={option}>
                {SORT_LABELS[option]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" className="h-8 bg-white" onClick={onSaveMonitor}>
          <BookmarkPlus className="h-3.5 w-3.5" />
          Monitor
        </Button>
      </div>
    </div>
  );
}
