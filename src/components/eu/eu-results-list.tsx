"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ChevronDown,
  Database,
  ExternalLink,
  FileSearch,
  Lightbulb,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { SearchResponse, SearchResult } from "@/lib/types";
import { useAutoSyncOptional } from "@/components/layout/auto-sync-provider";
import { syncEuSourcesFromClient } from "@/lib/sync/sync-client";
import { isEuDemoSeedEnabled } from "@/lib/supabase/config";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EuResultCard } from "@/components/eu/eu-result-card";

const FILTER_SUGGESTIONS = [
  "Verlaag de minimale contextmatch",
  "Verbreed de periode of verwijder documenttypefilters",
  "Probeer wildcards, bijvoorbeeld duurzaamheid*",
  "Gebruik OR met | tussen synoniemen",
];

function groupPageResults(results: SearchResult[]) {
  const map = new Map<string, SearchResult[]>();
  for (const result of results) {
    const key = format(parseISO(result.document.publishedAt), "yyyy-MM-dd");
    const list = map.get(key) ?? [];
    list.push(result);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, groupResults]) => ({
      dateKey,
      label: format(parseISO(`${dateKey}T12:00:00.000Z`), "EEEE d MMMM yyyy", {
        locale: nl,
      }),
      results: groupResults,
    }));
}

function ResultsSkeleton() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-16 w-full" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-6 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EuResultsList({
  searchResponse,
  loading,
  catalogCount,
}: {
  searchResponse: SearchResponse | null;
  loading: boolean;
  catalogCount: number;
}) {
  const pageSize = useEuDashboardStore((s) => s.pageSize);
  const setMinimumContextScore = useEuDashboardStore((s) => s.setMinimumContextScore);
  const setQuery = useEuDashboardStore((s) => s.setQuery);
  const resetFilters = useEuDashboardStore((s) => s.resetFilters);
  const autoSync = useAutoSyncOptional();

  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [trackedResponse, setTrackedResponse] = useState(searchResponse);
  if (searchResponse !== trackedResponse) {
    setTrackedResponse(searchResponse);
    setVisibleCount(pageSize);
  }

  const totalResults = searchResponse?.results.length ?? 0;
  const hasMore = visibleCount < totalResults;
  const isAutoSyncing = autoSync?.status === "syncing";
  const showCatalogEmpty = !isEuDemoSeedEnabled() && catalogCount === 0;
  const matchedIgnoringMinScore = searchResponse?.totalUnfiltered ?? 0;
  const showFilteredEmpty =
    !showCatalogEmpty && totalResults === 0 && matchedIgnoringMinScore > 0;
  const showNoMatches =
    !showCatalogEmpty && totalResults === 0 && matchedIgnoringMinScore === 0;

  const handleSyncEu = useCallback(async () => {
    if (syncing || isAutoSyncing) return;
    setSyncing(true);
    try {
      const outcome = await syncEuSourcesFromClient();
      if (outcome.totalDocuments > 0) {
        toast.success(
          `${outcome.totalDocuments} Europese documenten geladen en opgeslagen in deze browser.`,
        );
      } else if (outcome.errors.length > 0) {
        toast.error(outcome.errors[0]?.message ?? "EU-synchronisatie mislukt");
      } else {
        toast.message("Synchronisatie voltooid — geen nieuwe documenten gevonden.");
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "EU-synchronisatie mislukt",
      );
    } finally {
      setSyncing(false);
    }
  }, [isAutoSyncing, syncing]);

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    window.setTimeout(() => {
      setVisibleCount((count) => Math.min(totalResults, count + pageSize));
      setLoadingMore(false);
    }, 150);
  }, [pageSize, totalResults]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore, loadingMore]);

  const pageGroups = useMemo(() => {
    if (!searchResponse) return [];
    const slice = searchResponse.results.slice(0, visibleCount);
    return groupPageResults(slice);
  }, [visibleCount, searchResponse]);

  if (loading || !searchResponse) {
    return <ResultsSkeleton />;
  }

  if (searchResponse.results.length === 0) {
    if (showCatalogEmpty) {
      return (
        <div className="rounded-2xl border border-dashed border-indigo-300 bg-white px-6 py-12 text-center">
          <Database className="mx-auto h-10 w-10 text-indigo-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Nog geen Europese documenten
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">
            Live EU-bronnen (Have Your Say, EUR-Lex, Cellar, Publicatieblad) moeten één keer
            worden gesynchroniseerd. Daarna blijven documenten bewaard in deze browser.
          </p>
          {(isAutoSyncing || syncing) && (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm text-indigo-700">
              <Loader2 className="h-4 w-4 animate-spin" />
              {isAutoSyncing ? "Automatische synchronisatie bezig…" : "EU-bronnen synchroniseren…"}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              onClick={() => void handleSyncEu()}
              disabled={syncing || isAutoSyncing}
            >
              {syncing || isAutoSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Synchroniseer EU-bronnen nu
            </Button>
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/sources?tab=eu">
                <ExternalLink className="h-3.5 w-3.5" />
                Databronnen (tab EU)
              </Link>
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <FileSearch className="mx-auto h-10 w-10 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">
          Geen EU-resultaten gevonden
        </h3>
        {showFilteredEmpty ? (
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Er zijn {matchedIgnoringMinScore} treffers op termen in de catalogus ({catalogCount}{" "}
            documenten), maar die vallen weg door filters of de minimale contextscore.
          </p>
        ) : showNoMatches && catalogCount > 0 ? (
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Geen treffers in {catalogCount} catalogusdocumenten voor deze zoekopdracht. Probeer
            bredere termen, OR (|), of een wildcard.
          </p>
        ) : (
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Pas uw zoekopdracht of EU-filters aan. Enkele tips om meer documenten te vinden:
          </p>
        )}
        <ul className="mx-auto mt-4 max-w-sm space-y-2 text-left text-sm text-slate-600">
          {FILTER_SUGGESTIONS.map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {showFilteredEmpty && (
            <Button type="button" onClick={() => setQuery("")}>
              Toon alle documenten
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setMinimumContextScore(0)}>
            Contextscore uitzetten
          </Button>
          <Button type="button" variant="secondary" onClick={() => resetFilters()}>
            Filters resetten
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {pageGroups.map((group) => (
        <section key={group.dateKey} className="space-y-2.5">
          <h4 className="px-0.5 text-xs font-medium capitalize tracking-wide text-slate-400">{group.label}</h4>
          <div className="space-y-2.5">
            {group.results.map((result) => (
              <EuResultCard key={result.document.id} result={result} />
            ))}
          </div>
        </section>
      ))}

      <p aria-live="polite" className="sr-only">
        {`${Math.min(visibleCount, totalResults)} van ${totalResults} resultaten geladen`}
      </p>

      {hasMore ? (
        <div className="flex flex-col items-center gap-2 border-t border-slate-200 pt-3">
          <p className="text-xs text-slate-500">
            {Math.min(visibleCount, totalResults)} van {totalResults} resultaten getoond
          </p>
          <Button type="button" variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Meer laden
          </Button>
          <div ref={sentinelRef} aria-hidden="true" className="h-1 w-full" />
        </div>
      ) : (
        totalResults > pageSize && (
          <p className="border-t border-slate-200 pt-3 text-center text-xs text-slate-400">
            Alle {totalResults} resultaten getoond
          </p>
        )
      )}
    </div>
  );
}
