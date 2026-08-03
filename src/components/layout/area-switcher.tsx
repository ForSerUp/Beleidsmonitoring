"use client";

import { useRouter } from "next/navigation";
import { Globe2, Landmark } from "lucide-react";
import {
  setStoredMonitoringArea,
  useCurrentMonitoringArea,
} from "@/lib/eu/use-monitoring-area";
import { cn } from "@/lib/utils";

/**
 * Prominent NL / EU segmented control — the primary way to switch
 * monitoring environments. Deliberately placed in the top navigation (not
 * tucked away in the filter column) so the active area is always obvious.
 * Works on mobile/tablet: labels collapse to short forms below `sm`.
 */
export function AreaSwitcher({ className }: { className?: string }) {
  const router = useRouter();
  const area = useCurrentMonitoringArea();

  function go(next: "NL" | "EU") {
    if (next === area) return;
    setStoredMonitoringArea(next);
    router.push(next === "EU" ? "/monitoring/eu" : "/monitoring/nl");
  }

  return (
    <div
      role="tablist"
      aria-label="Monitoringsgebied"
      className={cn(
        "flex shrink-0 items-center gap-0.5 rounded-full bg-white/10 p-0.5",
        className,
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={area === "NL"}
        onClick={() => go("NL")}
        className={cn(
          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors sm:px-3 sm:text-sm",
          area === "NL"
            ? "bg-white text-slate-900 shadow-sm"
            : "text-white/80 hover:bg-white/10 hover:text-white",
        )}
      >
        <Landmark className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">Nederland</span>
        <span className="sm:hidden">NL</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={area === "EU"}
        onClick={() => go("EU")}
        className={cn(
          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors sm:px-3 sm:text-sm",
          area === "EU"
            ? "bg-white text-slate-900 shadow-sm"
            : "text-white/80 hover:bg-white/10 hover:text-white",
        )}
      >
        <Globe2 className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">Europese Unie</span>
        <span className="sm:hidden">EU</span>
      </button>
    </div>
  );
}
