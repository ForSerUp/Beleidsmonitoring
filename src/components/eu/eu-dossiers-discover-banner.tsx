"use client";

import { ArrowRight, FileStack, RefreshCw } from "lucide-react";
import { useEuLiveDossierCount } from "@/lib/data/live-status";
import { refreshEuDossiers } from "@/lib/eu/store";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { Button } from "@/components/ui/button";

export function EuDossiersDiscoverBanner({
  catalogCount,
  visibleCount,
}: {
  catalogCount: number;
  visibleCount: number;
}) {
  const dossierCount = useEuLiveDossierCount();
  const resultView = useEuDashboardStore((s) => s.resultView);
  const setResultView = useEuDashboardStore((s) => s.setResultView);

  if (resultView !== "documents" || catalogCount === 0) return null;

  if (dossierCount > 0) {
    return (
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-indigo-950">
              {catalogCount} documenten · {dossierCount} dossier
              {dossierCount === 1 ? "" : "s"} beschikbaar
            </p>
            <p className="mt-0.5 text-xs text-indigo-800/90">
              U bekijkt losse documenten. Open tab{" "}
              <span className="font-semibold">Dossiers</span> voor tijdlijnen,
              gekoppelde stukken en procedure-overzicht.
              {visibleCount < catalogCount
                ? ` (${visibleCount} resultaten getoond na filters)`
                : null}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="shrink-0 bg-indigo-600 hover:bg-indigo-700"
            onClick={() => setResultView("dossiers")}
          >
            <FileStack className="h-3.5 w-3.5" />
            Open Dossiers
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-amber-950">
            {catalogCount} documenten · nog geen dossiers gekoppeld
          </p>
          <p className="mt-0.5 text-xs text-amber-900/90">
            Dossiers worden aangemaakt uit Commissievoorstellen (CELEX/COM) en
            EP-verslagen met procedure-ID. Synchroniseer opnieuw of koppel handmatig.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0 border-amber-300 bg-white hover:bg-amber-50"
          onClick={() => refreshEuDossiers()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Dossiers opnieuw koppelen
        </Button>
      </div>
    </div>
  );
}
