"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ChevronDown,
  Database,
  FileSearch,
  Lightbulb,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { SearchResponse, SearchResult } from "@/lib/types";
import { useLiveDocumentCount } from "@/lib/data/live-status";
import { isDemoMode, isGuestLiveMode } from "@/lib/supabase/config";
import {
  applySyncResponse,
  postSourceSync,
  refreshLiveCatalogIfNeeded,
} from "@/lib/sync/sync-client";
import { useAutoSyncOptional } from "@/components/layout/auto-sync-provider";
import { useDashboardStore } from "@/store/dashboard-store";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ResultCard } from "@/components/search/result-card";

const EMPTY_SUGGESTIONS = [
  "Verlaag de minimale contextmatch",
  "Verbreed de periode of verwijder documenttypefilters",
  'Probeer wildcards, bijvoorbeeld natuurherstel*',
  'Gebruik OR met | tussen synoniemen',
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
        <div
          key={index}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
        >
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

export function ResultsList({
  searchResponse,
  loading,
  onLoadMoreFromIndex,
  loadingMoreFromIndex = false,
}: {
  searchResponse: SearchResponse | null;
  loading: boolean;
  onLoadMoreFromIndex?: () => void | Promise<void>;
  loadingMoreFromIndex?: boolean;
}) {
  const pageSize = useDashboardStore((s) => s.pageSize);
  const setMinimumContextScore = useDashboardStore(
    (s) => s.setMinimumContextScore,
  );
  const resetFilters = useDashboardStore((s) => s.resetFilters);
  const catalogCount = useLiveDocumentCount();
  const autoSync = useAutoSyncOptional();
  const [syncing, setSyncing] = useState(false);

  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Reset the visible window whenever the underlying result set changes
  // (new query, filters, sort, or hidden documents). Adjusting state during
  // render (rather than in an effect) avoids an extra render pass.
  const [trackedResponse, setTrackedResponse] = useState(searchResponse);
  if (searchResponse !== trackedResponse) {
    setTrackedResponse(searchResponse);
    setVisibleCount(pageSize);
  }

  const totalResults = searchResponse?.results.length ?? 0;
  const hasMoreLocal = visibleCount < totalResults;
  const hasMoreInIndex = Boolean(searchResponse?.hasMoreInIndex);
  const hasMore = hasMoreLocal || hasMoreInIndex;
  const isLoadingMore = loadingMore || loadingMoreFromIndex;
  const isAutoSyncing = autoSync?.status === "syncing";
  const showCatalogEmpty = !isDemoMode() && catalogCount === 0;
  const matchedIgnoringMinScore = searchResponse?.totalUnfiltered ?? 0;
  const showFilteredEmpty =
    !showCatalogEmpty && totalResults === 0 && matchedIgnoringMinScore > 0;
  const showNoMatches =
    !showCatalogEmpty && totalResults === 0 && matchedIgnoringMinScore === 0;

  const handleSyncNl = useCallback(async () => {
    if (syncing || isAutoSyncing) return;
    setSyncing(true);
    try {
      const data = await postSourceSync("all");
      const outcome = applySyncResponse(data, "NL");
      await refreshLiveCatalogIfNeeded({ persistWarning: data.persistWarning });
      if (outcome.totalDocuments > 0) {
        toast.success(`${outcome.totalDocuments} Nederlandse documenten geladen.`);
      } else if (outcome.errors.length > 0) {
        toast.error(outcome.errors[0]?.message ?? "NL-synchronisatie mislukt");
      } else {
        toast.message("Synchronisatie voltooid — geen nieuwe documenten gevonden.");
      }
      if (data.persistWarning) {
        toast.warning(
          `Niet opgeslagen in Supabase: ${data.persistWarning}. Controleer migraties 001/002 en SUPABASE_SERVICE_ROLE_KEY.`,
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "NL-synchronisatie mislukt",
      );
    } finally {
      setSyncing(false);
    }
  }, [isAutoSyncing, syncing]);

  const loadMore = useCallback(() => {
    if (!hasMoreLocal && hasMoreInIndex && onLoadMoreFromIndex) {
      void onLoadMoreFromIndex();
      return;
    }
    setLoadingMore(true);
    window.setTimeout(() => {
      setVisibleCount((count) => Math.min(totalResults, count + pageSize));
      setLoadingMore(false);
    }, 150);
  }, [
    hasMoreInIndex,
    hasMoreLocal,
    onLoadMoreFromIndex,
    pageSize,
    totalResults,
  ]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || isLoadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, loadMore]);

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
        <div className="rounded-2xl border border-dashed border-blue-300 bg-white px-6 py-12 text-center">
          <Database className="mx-auto h-10 w-10 text-blue-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Nog geen Nederlandse documenten
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">
            De catalogus is leeg. Synchroniseer bronnen (of wacht op de
            automatische sync). Op productie moeten Supabase-migraties{" "}
            <code className="rounded bg-slate-100 px-1 text-xs">001_initial.sql</code>{" "}
            en{" "}
            <code className="rounded bg-slate-100 px-1 text-xs">002_eu_persistence.sql</code>{" "}
            uitgevoerd zijn, anders blijft opslaan stilzwijgend mislukken.
          </p>
          {(isAutoSyncing || syncing) && (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm text-blue-700">
              <Loader2 className="h-4 w-4 animate-spin" />
              {isAutoSyncing
                ? "Automatische synchronisatie bezig…"
                : "NL-bronnen synchroniseren…"}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              onClick={() => void handleSyncNl()}
              disabled={syncing || isAutoSyncing}
            >
              {syncing || isAutoSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Synchroniseer NL-bronnen nu
            </Button>
            {!isGuestLiveMode() && (
              <Button type="button" variant="outline" asChild>
                <Link href="/admin/sources">Naar bronnenbeheer</Link>
              </Button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <FileSearch className="mx-auto h-10 w-10 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">
          {showFilteredEmpty
            ? "Geen resultaten met deze filters"
            : "Geen resultaten gevonden"}
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          {showFilteredEmpty
            ? `Er zijn ${matchedIgnoringMinScore} treffers op termen, maar die vallen weg door filters of de minimale contextscore.`
            : showNoMatches && catalogCount > 0
              ? `Geen treffers in ${catalogCount} catalogusdocumenten voor deze zoekopdracht (binnen de actieve periode- en organisatiefilters). Probeer bredere termen, OR (|), een wildcard, of minder organisatiefilters.`
              : "Pas uw zoekopdracht of filters aan. Enkele tips om meer documenten te vinden:"}
        </p>
        <ul className="mx-auto mt-4 max-w-sm space-y-2 text-left text-sm text-slate-600">
          {(showFilteredEmpty
            ? EMPTY_SUGGESTIONS
            : EMPTY_SUGGESTIONS.filter(
                (tip) => tip !== "Verlaag de minimale contextmatch",
              )
          ).map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {showFilteredEmpty && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setMinimumContextScore(0)}
            >
              Contextscore uitzetten
            </Button>
          )}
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
          <h4 className="px-0.5 text-xs font-medium capitalize tracking-wide text-slate-400">
            {group.label}
          </h4>
          <div className="space-y-2.5">
            {group.results.map((result) => (
              <ResultCard key={result.document.id} result={result} />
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
            {Math.min(visibleCount, totalResults)} van {totalResults} geladen
            {typeof searchResponse?.ftsTotal === "number"
              ? ` (${searchResponse.ftsTotal} in index)`
              : ""}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadMore}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {hasMoreInIndex && !hasMoreLocal
              ? "Meer uit archief laden"
              : "Meer laden"}
          </Button>
          {/* Auto-loads more results as this sentinel scrolls into view; the
              button above keeps the action reachable via keyboard/screen reader. */}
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
