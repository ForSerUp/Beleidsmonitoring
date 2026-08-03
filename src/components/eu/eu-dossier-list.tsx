"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FileStack, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  getDocumentsForDossier,
  getEuDocuments,
  getEuDossiers,
  refreshEuDossiers,
  upsertEuDocuments,
  upsertEuDossiers,
} from "@/lib/eu/store";
import { syncEuSourcesFromClient } from "@/lib/sync/sync-client";
import { isEuDemoSeedEnabled } from "@/lib/supabase/config";
import type { LegislativeDossier } from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { EuDossierCard } from "@/components/eu/eu-dossier-card";
import { EuMonitorFormDialog } from "@/components/eu/eu-monitor-form-dialog";
import { Button } from "@/components/ui/button";

function matchesQuery(dossier: LegislativeDossier, query: string): boolean {
  if (!query.trim()) return true;
  const haystack = [
    dossier.title,
    dossier.titleNl,
    dossier.titleEn,
    dossier.summary,
    dossier.procedureId,
    dossier.comNumber,
    dossier.celexNumber,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const terms = query
    .toLowerCase()
    .replace(/"/g, "")
    .split(/[\s|]+/)
    .filter(Boolean);
  return terms.some((term) => haystack.includes(term.replace(/\*$/, "")));
}

export function EuDossierList() {
  const query = useEuDashboardStore((s) => s.query);
  const institutions = useEuDashboardStore((s) => s.institutions);
  const policyAreas = useEuDashboardStore((s) => s.policyAreas);
  const procedureTypes = useEuDashboardStore((s) => s.procedureTypes);
  const euStatuses = useEuDashboardStore((s) => s.euStatuses);
  const legislativeStages = useEuDashboardStore((s) => s.legislativeStages);
  const committees = useEuDashboardStore((s) => s.committees);

  const [monitorDialogFor, setMonitorDialogFor] = useState<LegislativeDossier | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [batchEnriching, setBatchEnriching] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  async function handleResync() {
    if (syncing) return;
    setSyncing(true);
    try {
      const outcome = await syncEuSourcesFromClient();
      refreshEuDossiers();
      setRefreshKey((k) => k + 1);
      if (outcome.totalDocuments > 0) {
        toast.success(
          `${outcome.totalDocuments} documenten gesynchroniseerd — dossiers opnieuw gekoppeld.`,
        );
      } else {
        toast.message("Synchronisatie voltooid — dossiers opnieuw gekoppeld.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Synchronisatie mislukt");
    } finally {
      setSyncing(false);
    }
  }

  const allDossiers = useMemo(() => {
    const all = getEuDossiers().filter((d) =>
      isEuDemoSeedEnabled()
        ? true
        : d.id.startsWith("eu-dos-live-") || /^[0-9a-f-]{36}$/i.test(d.id),
    );
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const dossiers = useMemo(() => {
    return allDossiers.filter((dossier) => {
      if (!matchesQuery(dossier, query)) return false;
      if (institutions.length > 0 && !dossier.institutions.some((i) => institutions.includes(i))) {
        return false;
      }
      if (policyAreas.length > 0 && !dossier.policyAreas.some((a) => policyAreas.includes(a))) {
        return false;
      }
      if (procedureTypes.length > 0 && !procedureTypes.includes(dossier.procedureType)) {
        return false;
      }
      if (euStatuses.length > 0 && !euStatuses.includes(dossier.status)) {
        return false;
      }
      if (legislativeStages.length > 0 && !legislativeStages.includes(dossier.currentStage)) {
        return false;
      }
      if (
        committees.length > 0 &&
        (!dossier.responsibleCommittee || !committees.includes(dossier.responsibleCommittee))
      ) {
        return false;
      }
      return true;
    });
  }, [
    allDossiers,
    committees,
    euStatuses,
    institutions,
    legislativeStages,
    policyAreas,
    procedureTypes,
    query,
  ]);

  async function handleBatchEnrich() {
    if (batchEnriching || dossiers.length === 0) return;
    setBatchEnriching(true);
    try {
      const ranked = [...dossiers].sort((a, b) => {
        const aThin = getDocumentsForDossier(a.id).length;
        const bThin = getDocumentsForDossier(b.id).length;
        return aThin - bThin;
      });
      const batch = ranked.slice(0, 25);
      setBatchProgress(`0 / ${batch.length}`);

      const response = await fetch("/api/eu/dossier/enrich-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dossiers: batch.map((dossier) => ({
            dossierId: dossier.id,
            celexNumber: dossier.celexNumber,
            comNumber: dossier.comNumber,
            procedureId: dossier.procedureId,
            title: dossier.titleNl ?? dossier.title,
            titleEn: dossier.titleEn,
            committee: dossier.responsibleCommittee,
            seedEpIdentifiers: getDocumentsForDossier(dossier.id)
              .filter((d) => d.source === "ep_open_data")
              .flatMap(
                (d) => [d.externalId, d.epDocumentNumber].filter(Boolean) as string[],
              ),
          })),
          existingDocuments: getEuDocuments(),
          existingDossiers: getEuDossiers(),
          persist: true,
          delayMs: 900,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        documents?: Parameters<typeof upsertEuDocuments>[0];
        dossiers?: LegislativeDossier[];
        totalFetched?: number;
        totalLinked?: number;
      };
      if (!data.ok) throw new Error(data.error ?? "Batch verrijking mislukt");

      if (data.documents?.length) upsertEuDocuments(data.documents);
      if (data.dossiers?.length) upsertEuDossiers(data.dossiers);
      refreshEuDossiers();
      setRefreshKey((k) => k + 1);
      setBatchProgress(`${batch.length} / ${batch.length}`);
      toast.success(
        `Batch klaar: ${data.totalFetched ?? 0} bron(nen) gevonden, ${data.totalLinked ?? 0} gekoppeld over ${batch.length} dossier(s).`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Batch verrijking mislukt");
    } finally {
      setBatchEnriching(false);
      setBatchProgress(null);
    }
  }

  if (dossiers.length === 0) {
    const hasFilters =
      query.trim().length > 0 ||
      institutions.length > 0 ||
      policyAreas.length > 0 ||
      procedureTypes.length > 0 ||
      euStatuses.length > 0 ||
      legislativeStages.length > 0 ||
      committees.length > 0;

    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <FileStack className="mx-auto h-10 w-10 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">
          {hasFilters ? "Geen dossiers gevonden" : "Nog geen EU-dossiers"}
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          {hasFilters
            ? "Pas uw zoekopdracht of EU-filters aan."
            : "Dossiers zijn de primaire ingang voor Europese monitoring: tijdlijn, verbonden dossiers en leesbare documenten per procedure. Ze worden aangemaakt bij sync uit Commissievoorstellen (CELEX/COM) en EP-verslagen met procedure-ID."}
        </p>
        {!hasFilters && allDossiers.length === 0 && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={syncing}
              onClick={() => void handleResync()}
            >
              {syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Opnieuw synchroniseren
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                refreshEuDossiers();
                setRefreshKey((k) => k + 1);
              }}
            >
              Dossiers opnieuw koppelen
            </Button>
            <Button type="button" variant="outline" size="sm" asChild>
              <Link href="/monitoring/eu?view=documents">Naar Documenten-tab</Link>
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{dossiers.length} dossier(s) gevonden</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={batchEnriching}
          onClick={() => void handleBatchEnrich()}
        >
          {batchEnriching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {batchEnriching
            ? `Bronnen ophalen… ${batchProgress ?? ""}`
            : "Bronnen ophalen voor alle dossiers"}
        </Button>
      </div>
      {dossiers.map((dossier) => (
        <EuDossierCard key={dossier.id} dossier={dossier} onSaveMonitor={setMonitorDialogFor} />
      ))}

      <EuMonitorFormDialog
        open={!!monitorDialogFor}
        onOpenChange={(open) => {
          if (!open) setMonitorDialogFor(null);
        }}
        defaultQuery={
          monitorDialogFor
            ? `"${monitorDialogFor.procedureId}" | ${monitorDialogFor.title.split(" ").slice(0, 4).join(" ")}`
            : undefined
        }
      />
    </div>
  );
}
