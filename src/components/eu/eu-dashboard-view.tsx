"use client";

import { startTransition, useEffect, useMemo, useState } from "react";
import { FileStack, FileText } from "lucide-react";
import { useDocumentsVersion, useEuLiveDocumentCount, useEuLiveDossierCount } from "@/lib/data/live-status";
import { EMPTY_ANALYSIS, EMPTY_SEARCH_RESPONSE } from "@/lib/data/empty-search";
import { buildAnalysis, projectSearchResponse } from "@/lib/search/search-service";
import { buildEuSearchFilters, searchEuDocuments } from "@/lib/eu/search";
import { buildEuAnalysisExtras } from "@/lib/eu/analysis";
import { getEuDossiers, getEuMonitors } from "@/lib/eu/store";
import type { AnalysisData, SearchResponse } from "@/lib/types";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { cn } from "@/lib/utils";
import { EuFilterSidebar } from "@/components/eu/eu-filter-sidebar";
import { EuResultsList } from "@/components/eu/eu-results-list";
import { EuResultsToolbar } from "@/components/eu/eu-results-toolbar";
import { EuSearchPanel } from "@/components/eu/eu-search-panel";
import { EuDossierList } from "@/components/eu/eu-dossier-list";
import { EuMonitorFormDialog } from "@/components/eu/eu-monitor-form-dialog";
import { EuAnalysisExtras } from "@/components/eu/eu-analysis-extras";
import { AnalysisPanel } from "@/components/analysis/analysis-panel";
import { MonitorsSidebar } from "@/components/monitors/monitors-sidebar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function EuDashboardView() {
  const query = useEuDashboardStore((s) => s.query);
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
  const sort = useEuDashboardStore((s) => s.sort);
  const mainTab = useEuDashboardStore((s) => s.mainTab);
  const setMainTab = useEuDashboardStore((s) => s.setMainTab);
  const resultView = useEuDashboardStore((s) => s.resultView);
  const setResultView = useEuDashboardStore((s) => s.setResultView);
  const isSearching = useEuDashboardStore((s) => s.isSearching);
  const setIsSearching = useEuDashboardStore((s) => s.setIsSearching);
  const hiddenDocumentIds = useEuDashboardStore((s) => s.hiddenDocumentIds);
  const documentsVersion = useDocumentsVersion();
  const catalogCount = useEuLiveDocumentCount();
  const dossierCount = useEuLiveDossierCount();

  const [monitorDialogOpen, setMonitorDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchResponse, setSearchResponse] = useState<SearchResponse>(
    EMPTY_SEARCH_RESPONSE,
  );

  const filters = useMemo(
    () =>
      buildEuSearchFilters({
        dateFrom,
        dateTo,
        minimumContextScore,
        institutions,
        documentTypes,
        policyAreas,
        euSources,
        legislativeStages,
        procedureTypes,
        euStatuses,
        committees,
      }),
    [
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
    ],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setIsSearching(true);

    const timer = window.setTimeout(() => {
      startTransition(() => {
        if (cancelled) return;
        const response = searchEuDocuments(query, filters, sort);
        if (hiddenDocumentIds.length === 0) {
          setSearchResponse(response);
        } else {
          const hidden = new Set(hiddenDocumentIds);
          const results = response.results.filter(
            (item) => !hidden.has(item.document.id),
          );
          setSearchResponse(projectSearchResponse(response, results));
        }
        setLoading(false);
        setIsSearching(false);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    filters,
    hiddenDocumentIds,
    query,
    setIsSearching,
    sort,
    documentsVersion,
  ]);

  const analysis = useMemo((): AnalysisData => {
    if (mainTab !== "analysis") return EMPTY_ANALYSIS;
    return buildAnalysis(searchResponse.results, getEuMonitors());
  }, [mainTab, searchResponse]);

  const analysisExtras = useMemo(() => {
    if (mainTab !== "analysis") return null;
    return buildEuAnalysisExtras(
      searchResponse.results,
      getEuDossiers(),
      getEuMonitors(),
    );
  }, [mainTab, searchResponse]);

  const showLoading = loading || isSearching;

  return (
    <div
      className={cn(
        "grid min-h-0 w-full flex-1 grid-cols-1 overflow-hidden",
        "lg:grid-cols-[240px_minmax(0,1fr)_220px]",
        "xl:grid-cols-[260px_minmax(0,1fr)_240px]",
        "h-full max-h-full",
      )}
    >
      <EuFilterSidebar facetCounts={searchResponse.facetCounts} className="min-h-0 overflow-hidden" />

      <main className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-[#f7f8fb]">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#f7f8fb]/95 px-5 py-3 backdrop-blur">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <Tabs
                value={mainTab}
                onValueChange={(value) => {
                  if (value === "search" || value === "analysis") setMainTab(value);
                }}
              >
                <TabsList className="bg-white shadow-sm">
                  <TabsTrigger value="search">Zoeken</TabsTrigger>
                  <TabsTrigger value="analysis">Analyse</TabsTrigger>
                </TabsList>
              </Tabs>

              {mainTab === "search" && (
                <Tabs
                  value={resultView}
                  onValueChange={(value) => {
                    if (value === "documents" || value === "dossiers") setResultView(value);
                  }}
                >
                  <TabsList className="bg-white shadow-sm">
                    <TabsTrigger value="dossiers" className="relative">
                      <FileStack className="mr-1.5 h-3.5 w-3.5" />
                      Dossiers
                      {dossierCount > 0 && (
                        <span className="ml-1.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                          {dossierCount}
                        </span>
                      )}
                    </TabsTrigger>
                    <TabsTrigger value="documents">
                      <FileText className="mr-1.5 h-3.5 w-3.5" />
                      Losse documenten
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
            </div>
            {mainTab === "search" && resultView === "documents" && <EuSearchPanel />}
            {mainTab === "search" && resultView === "dossiers" && (
              <p className="text-xs text-slate-500">
                Dossiers zijn de primaire ingang: open een dossier voor tijdlijn, gerelateerde
                dossiers en leesbare documenten binnen die procedure.
              </p>
            )}
          </div>

          <div className="space-y-4 px-5 py-4">
            {mainTab === "search" ? (
              resultView === "dossiers" ? (
                <EuDossierList />
              ) : (
                <>
                  <EuResultsToolbar
                    visible={searchResponse.visibleCount}
                    total={searchResponse.totalCount}
                    catalogCount={catalogCount}
                    onSaveMonitor={() => setMonitorDialogOpen(true)}
                  />
                  <EuResultsList
                    searchResponse={searchResponse}
                    loading={showLoading}
                    catalogCount={catalogCount}
                  />
                </>
              )
            ) : (
              <div className="space-y-4">
                <AnalysisPanel analysis={analysis} />
                {analysisExtras && <EuAnalysisExtras analysis={analysisExtras} />}
              </div>
            )}
          </div>
        </div>
      </main>

      <MonitorsSidebar area="EU" className="min-h-0 overflow-hidden" />

      <EuMonitorFormDialog open={monitorDialogOpen} onOpenChange={setMonitorDialogOpen} defaultQuery={query} />
    </div>
  );
}
