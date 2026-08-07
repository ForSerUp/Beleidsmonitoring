"use client";

import { BookmarkPlus } from "lucide-react";
import type { SortOption } from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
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

export function ResultsToolbar({
  visible,
  total,
  indexTotal,
  onSaveMonitor,
}: {
  visible: number;
  total: number;
  indexTotal?: number | null;
  onSaveMonitor: () => void;
}) {
  const sort = useDashboardStore((s) => s.sort);
  const setSort = useDashboardStore((s) => s.setSort);

  const showIndexTotal =
    typeof indexTotal === "number" && indexTotal > total && indexTotal > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-500">
        {showIndexTotal ? (
          <>
            <span className="font-semibold text-slate-900">
              {formatNumber(total)}
            </span>
            <span className="mx-1 text-slate-300">/</span>
            {formatNumber(indexTotal)} resultaten
          </>
        ) : visible === total ? (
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
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={sort}
          onValueChange={(value) => setSort(value as SortOption)}
        >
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 bg-white"
          onClick={onSaveMonitor}
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Monitor
        </Button>
      </div>
    </div>
  );
}
