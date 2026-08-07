"use client";

import { startTransition, useEffect, useMemo, useState } from "react";
import {
  getMonitors,
  searchCatalog,
} from "@/lib/data/repository";
import { EMPTY_ANALYSIS, EMPTY_SEARCH_RESPONSE } from "@/lib/data/empty-search";
import { useDocumentsVersion } from "@/lib/data/live-status";
import {
  buildAnalysis,
  projectSearchResponse,
} from "@/lib/search/search-service";
import {
  fetchNextArchivePage,
  searchArchiveCatalog,
  shouldUseArchiveSearch,
  ARCHIVE_PAGE_SIZE,
} from "@/lib/search/archive-search-client";
import type { AnalysisData, SearchResponse } from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
import { FilterSidebar } from "@/components/filters/filter-sidebar";
import { AnalysisPanel } from "@/components/analysis/analysis-panel";
import { MonitorsSidebar } from "@/components/monitors/monitors-sidebar";
import { MonitorFormDialog } from "@/components/monitors/monitor-form-dialog";
import { ResultsList } from "@/components/search/results-list";
import { ResultsToolbar } from "@/components/search/results-toolbar";
import { SearchPanel } from "@/components/search/search-panel";
import { SearchScopeBanner } from "@/components/search/search-scope-banner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export function DashboardView() {
  const query = useDashboardStore((s) => s.query);
  const dateFrom = useDashboardStore((s) => s.dateFrom);
  const dateTo = useDashboardStore((s) => s.dateTo);
  const minimumContextScore = useDashboardStore((s) => s.minimumContextScore);
  const organisations = useDashboardStore((s) => s.organisations);
  const documentTypes = useDashboardStore((s) => s.documentTypes);
  const topics = useDashboardStore((s) => s.topics);
  const politicalParties = useDashboardStore((s) => s.politicalParties);
  const politicians = useDashboardStore((s) => s.politicians);
  const committees = useDashboardStore((s) => s.committees);
  const sort = useDashboardStore((s) => s.sort);
  const mainTab = useDashboardStore((s) => s.mainTab);
  const setMainTab = useDashboardStore((s) => s.setMainTab);
  const isSearching = useDashboardStore((s) => s.isSearching);
  const setIsSearching = useDashboardStore((s) => s.setIsSearching);
  const hiddenDocumentIds = useDashboardStore((s) => s.hiddenDocumentIds);

  const [monitorDialogOpen, setMonitorDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchResponse, setSearchResponse] = useState<SearchResponse>(
    EMPTY_SEARCH_RESPONSE,
  );
  const [archiveOffset, setArchiveOffset] = useState(0);
  const [loadingMoreFromIndex, setLoadingMoreFromIndex] = useState(false);
  const documentsVersion = useDocumentsVersion();

  const filters = useMemo(
    () => ({
      dateFrom,
      dateTo,
      organisations,
      documentTypes,
      topics,
      politicalParties,
      politicians,
      committees,
      minimumContextScore,
    }),
    [
      committees,
      dateFrom,
      dateTo,
      documentTypes,
      minimumContextScore,
      organisations,
      politicalParties,
      politicians,
      topics,
    ],
  );

  // Run search after paint — archive FTS when query present, else local catalog.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setIsSearching(true);

    const runSearch = async () => {
      let response: SearchResponse;
      setArchiveOffset(0);

      if (shouldUseArchiveSearch(query)) {
        const archive = await searchArchiveCatalog(query, filters, sort, 0);
        response = archive.response;
      } else {
        response = searchCatalog(query, filters, sort);
      }

      if (cancelled) return;

      startTransition(() => {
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
    };

    const timer = window.setTimeout(() => {
      void runSearch();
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
    return buildAnalysis(searchResponse.results, getMonitors());
  }, [mainTab, searchResponse]);

  const showLoading = loading || isSearching;

  const handleLoadMoreFromIndex = async () => {
    if (
      loadingMoreFromIndex ||
      !searchResponse.hasMoreInIndex ||
      !shouldUseArchiveSearch(query)
    ) {
      return;
    }

    const nextOffset = archiveOffset + ARCHIVE_PAGE_SIZE;
    setLoadingMoreFromIndex(true);
    try {
      const existingDocuments = searchResponse.results.map(
        (item) => item.document,
      );
      const next = await fetchNextArchivePage(
        query,
        filters,
        sort,
        existingDocuments,
        nextOffset,
      );
      setArchiveOffset(nextOffset);
      if (hiddenDocumentIds.length === 0) {
        setSearchResponse(next.response);
      } else {
        const hidden = new Set(hiddenDocumentIds);
        const results = next.response.results.filter(
          (item) => !hidden.has(item.document.id),
        );
        setSearchResponse(projectSearchResponse(next.response, results));
      }
    } finally {
      setLoadingMoreFromIndex(false);
    }
  };

  return (
    <div
      className={cn(
        "grid min-h-0 w-full flex-1 grid-cols-1 overflow-hidden",
        "lg:grid-cols-[240px_minmax(0,1fr)_220px]",
        "xl:grid-cols-[260px_minmax(0,1fr)_240px]",
        "h-full max-h-full",
      )}
    >
      <FilterSidebar
        facetCounts={searchResponse.facetCounts}
        className="min-h-0 overflow-hidden"
      />

      <main className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-[#f7f8fa]">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#f7f8fa]/95 px-5 py-3 backdrop-blur">
            <div className="mb-3 flex items-center justify-between gap-3">
              <Tabs
                value={mainTab}
                onValueChange={(value) => {
                  if (value === "search" || value === "analysis") {
                    setMainTab(value);
                  }
                }}
              >
                <TabsList className="bg-white shadow-sm">
                  <TabsTrigger value="search">Zoeken</TabsTrigger>
                  <TabsTrigger value="analysis">Analyse</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            {mainTab === "search" && <SearchPanel />}
            {mainTab === "search" && <SearchScopeBanner />}
          </div>

          <div className="space-y-4 px-5 py-4">
            {mainTab === "search" ? (
              <>
                <ResultsToolbar
                  visible={Math.min(
                    searchResponse.visibleCount,
                    searchResponse.results.length,
                  )}
                  total={searchResponse.totalCount}
                  indexTotal={searchResponse.ftsTotal}
                  onSaveMonitor={() => setMonitorDialogOpen(true)}
                />
                <ResultsList
                  searchResponse={searchResponse}
                  loading={showLoading}
                  onLoadMoreFromIndex={
                    searchResponse.hasMoreInIndex
                      ? handleLoadMoreFromIndex
                      : undefined
                  }
                  loadingMoreFromIndex={loadingMoreFromIndex}
                />
              </>
            ) : (
              <AnalysisPanel analysis={analysis} />
            )}
          </div>
        </div>
      </main>

      <MonitorsSidebar className="min-h-0 overflow-hidden" />

      <MonitorFormDialog
        open={monitorDialogOpen}
        onOpenChange={setMonitorDialogOpen}
        defaultQuery={query}
      />
    </div>
  );
}
