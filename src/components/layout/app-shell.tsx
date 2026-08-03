"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { nl as nlLocale } from "date-fns/locale";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Database, Filter, Globe2, Landmark, Loader2, Radio, Wifi } from "lucide-react";
import { DEMO_BANNER, GUEST_LIVE_BANNER, GUEST_LIVE_BANNER_WITH_DOCS, HYBRID_BANNER, AUTO_SYNC_IN_PROGRESS } from "@/lib/constants";
import { EU_DEMO_BANNER, EU_EMPTY_BANNER } from "@/lib/eu/constants";
import { useCurrentMonitoringArea } from "@/lib/eu/use-monitoring-area";
import { useEuLiveDocumentCount, useLiveDocumentCount } from "@/lib/data/live-status";
import { isAutoSyncEnabled } from "@/lib/sync/config";
import { isDemoMode, isEuDemoSeedEnabled, isGuestLiveMode } from "@/lib/supabase/config";
import { useDashboardStore } from "@/store/dashboard-store";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { cn } from "@/lib/utils";
import { AppNavbar } from "@/components/layout/app-navbar";
import { AutoSyncProvider, useAutoSyncOptional } from "@/components/layout/auto-sync-provider";
import { LiveDataGate } from "@/components/layout/live-data-gate";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AutoSyncProvider>
      <AppShellInner>{children}</AppShellInner>
    </AutoSyncProvider>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const area = useCurrentMonitoringArea();
  const isEuRoute = pathname.startsWith("/monitoring/eu");
  const isNlRoute = pathname === "/" || pathname.startsWith("/monitoring/nl");

  const nlFiltersOpen = useDashboardStore((s) => s.filtersOpen);
  const nlMonitorsOpen = useDashboardStore((s) => s.monitorsOpen);
  const setNlFiltersOpen = useDashboardStore((s) => s.setFiltersOpen);
  const setNlMonitorsOpen = useDashboardStore((s) => s.setMonitorsOpen);
  const euFiltersOpen = useEuDashboardStore((s) => s.filtersOpen);
  const euMonitorsOpen = useEuDashboardStore((s) => s.monitorsOpen);
  const setEuFiltersOpen = useEuDashboardStore((s) => s.setFiltersOpen);
  const setEuMonitorsOpen = useEuDashboardStore((s) => s.setMonitorsOpen);

  const filtersOpen = isEuRoute ? euFiltersOpen : nlFiltersOpen;
  const monitorsOpen = isEuRoute ? euMonitorsOpen : nlMonitorsOpen;
  const setFiltersOpen = isEuRoute ? setEuFiltersOpen : setNlFiltersOpen;
  const setMonitorsOpen = isEuRoute ? setEuMonitorsOpen : setNlMonitorsOpen;

  // Subscribe only to URL-synced fields so the shell does not re-render on
  // unrelated store updates (e.g. isSearching).
  const nlQuery = useDashboardStore((s) => s.query);
  const nlDateFrom = useDashboardStore((s) => s.dateFrom);
  const nlDateTo = useDashboardStore((s) => s.dateTo);
  const nlScore = useDashboardStore((s) => s.minimumContextScore);
  const nlSort = useDashboardStore((s) => s.sort);
  const nlMainTab = useDashboardStore((s) => s.mainTab);
  const nlOrganisations = useDashboardStore((s) => s.organisations);
  const nlDocumentTypes = useDashboardStore((s) => s.documentTypes);
  const nlTopics = useDashboardStore((s) => s.topics);

  const euQuery = useEuDashboardStore((s) => s.query);
  const euDateFrom = useEuDashboardStore((s) => s.dateFrom);
  const euDateTo = useEuDashboardStore((s) => s.dateTo);
  const euScore = useEuDashboardStore((s) => s.minimumContextScore);
  const euSort = useEuDashboardStore((s) => s.sort);
  const euMainTab = useEuDashboardStore((s) => s.mainTab);
  const euResultView = useEuDashboardStore((s) => s.resultView);
  const euInstitutions = useEuDashboardStore((s) => s.institutions);
  const euDocumentTypes = useEuDashboardStore((s) => s.documentTypes);
  const euPolicyAreas = useEuDashboardStore((s) => s.policyAreas);

  const [hydrated, setHydrated] = useState(false);
  const applyingUrl = useRef(false);
  const liveDocumentCount = useLiveDocumentCount();
  const euLiveDocumentCount = useEuLiveDocumentCount();
  const autoSync = useAutoSyncOptional();

  const isAuthRoute = useMemo(
    () =>
      pathname.startsWith("/login") ||
      pathname.startsWith("/register") ||
      pathname.startsWith("/forgot-password"),
    [pathname],
  );

  useEffect(() => {
    setHydrated(true);
  }, []);

  // NL dashboard <-> URL sync (`/` and `/monitoring/nl`).
  useEffect(() => {
    if (!hydrated || !isNlRoute) return;
    applyingUrl.current = true;
    useDashboardStore
      .getState()
      .syncFromUrl(new URLSearchParams(searchParams.toString()));
    queueMicrotask(() => {
      applyingUrl.current = false;
    });
  }, [hydrated, isNlRoute, pathname, searchParams]);

  useEffect(() => {
    if (!hydrated || !isNlRoute || applyingUrl.current) return;
    const params = useDashboardStore.getState().toUrlParams();
    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) {
      router.replace(`${pathname}?${next}`, { scroll: false });
    }
  }, [
    hydrated,
    isNlRoute,
    pathname,
    nlQuery,
    nlDateFrom,
    nlDateTo,
    nlScore,
    nlSort,
    nlMainTab,
    nlOrganisations,
    nlDocumentTypes,
    nlTopics,
    router,
    searchParams,
  ]);

  // EU dashboard <-> URL sync (`/monitoring/eu`).
  useEffect(() => {
    if (!hydrated || !isEuRoute) return;
    applyingUrl.current = true;
    useEuDashboardStore
      .getState()
      .syncFromUrl(new URLSearchParams(searchParams.toString()));
    queueMicrotask(() => {
      applyingUrl.current = false;
    });
  }, [hydrated, isEuRoute, pathname, searchParams]);

  useEffect(() => {
    if (!hydrated || !isEuRoute || applyingUrl.current) return;
    const params = useEuDashboardStore.getState().toUrlParams();
    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) {
      router.replace(`${pathname}?${next}`, { scroll: false });
    }
  }, [
    hydrated,
    isEuRoute,
    pathname,
    euQuery,
    euDateFrom,
    euDateTo,
    euScore,
    euSort,
    euMainTab,
    euResultView,
    euInstitutions,
    euDocumentTypes,
    euPolicyAreas,
    router,
    searchParams,
  ]);

  const syncBanner = useMemo(() => {
    if (!isAutoSyncEnabled() || !autoSync) return null;
    if (autoSync.status === "syncing") {
      const phase = autoSync.phase;
      const area =
        phase === "NL" ? "NL" : phase === "EU" ? "EU" : ("both" as const);
      return AUTO_SYNC_IN_PROGRESS(area);
    }
    if (autoSync.lastAutoSyncAt) {
      const formatted = format(
        parseISO(autoSync.lastAutoSyncAt),
        "d MMM yyyy HH:mm",
        { locale: nlLocale },
      );
      return `Laatste automatische sync: ${formatted}`;
    }
    return null;
  }, [autoSync]);

  const euStatusBanner = useMemo(() => {
    if (isEuDemoSeedEnabled()) return EU_DEMO_BANNER;
    if (autoSync?.status === "syncing" && autoSync.phase === "EU") {
      return AUTO_SYNC_IN_PROGRESS("EU");
    }
    if (euLiveDocumentCount > 0) {
      const syncNote = syncBanner ? ` · ${syncBanner}` : "";
      const prefix = isGuestLiveMode()
        ? `${euLiveDocumentCount} EU-document${euLiveDocumentCount === 1 ? "" : "en"} (echte bronnen)`
        : `${euLiveDocumentCount} Europese document${euLiveDocumentCount === 1 ? "" : "en"} geladen`;
      return `${prefix}${syncNote}`;
    }
    if (autoSync?.status === "syncing") {
      return AUTO_SYNC_IN_PROGRESS("both");
    }
    return EU_EMPTY_BANNER;
  }, [autoSync, euLiveDocumentCount, syncBanner]);

  const nlStatusBanner = useMemo(() => {
    if (autoSync?.status === "syncing") {
      return syncBanner ?? AUTO_SYNC_IN_PROGRESS("NL");
    }
    if (isDemoMode()) {
      return liveDocumentCount > 0
        ? HYBRID_BANNER(liveDocumentCount)
        : DEMO_BANNER;
    }
    if (isGuestLiveMode()) {
      const base =
        liveDocumentCount > 0
          ? GUEST_LIVE_BANNER_WITH_DOCS(liveDocumentCount)
          : GUEST_LIVE_BANNER;
      return syncBanner ? `${base} · ${syncBanner}` : base;
    }
    return syncBanner
      ? `Livemodus — verbonden met Supabase · ${syncBanner}`
      : "Livemodus — verbonden met Supabase (gedeelde database)";
  }, [autoSync, liveDocumentCount, syncBanner]);

  if (isAuthRoute) {
    return (
      <TooltipProvider>
        {children}
        <Toaster richColors position="top-right" />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-screen flex-col bg-background">
        <AppNavbar />
        <div
          className={cn(
            "flex items-center justify-center gap-1.5 border-b px-4 py-1 text-center text-[11px] font-semibold uppercase tracking-wide",
            area === "EU"
              ? "border-indigo-200 bg-indigo-50 text-indigo-800"
              : "border-slate-200 bg-slate-50 text-slate-600",
          )}
        >
          {area === "EU" ? (
            <Globe2 className="h-3 w-3" />
          ) : (
            <Landmark className="h-3 w-3" />
          )}
          {area === "EU" ? "Europese monitoring" : "Nederlandse monitoring"}
        </div>
        {area === "EU" ? (
          <div className="flex items-center justify-center gap-1.5 border-b border-indigo-200 bg-indigo-50/60 px-4 py-1.5 text-center text-xs text-indigo-900">
            {autoSync?.status === "syncing" && (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            )}
            {euStatusBanner}
          </div>
        ) : (
          <div
            className={cn(
              "flex items-center justify-center gap-1.5 border-b px-4 py-1.5 text-center text-xs",
              isDemoMode() && liveDocumentCount === 0
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : isDemoMode()
                  ? "border-blue-200 bg-blue-50 text-blue-900"
                  : isGuestLiveMode()
                    ? "border-sky-200 bg-sky-50 text-sky-900"
                    : "border-emerald-200 bg-emerald-50 text-emerald-900",
            )}
          >
            {autoSync?.status === "syncing" ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            ) : isDemoMode() && liveDocumentCount > 0 ? (
              <Database className="h-3 w-3 shrink-0" />
            ) : (
              <Wifi className="h-3 w-3 shrink-0" />
            )}
            {nlStatusBanner}
          </div>
        )}
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setFiltersOpen(true)}
          >
            <Filter className="h-3.5 w-3.5" />
            Filters
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMonitorsOpen(true)}
          >
            <Radio className="h-3.5 w-3.5" />
            Monitors
          </Button>
        </div>
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
                Gegevens laden…
              </div>
            }
          >
            <LiveDataGate>{children}</LiveDataGate>
          </Suspense>
        </div>
        {(filtersOpen || monitorsOpen) && (
          <button
            type="button"
            aria-label="Sluit paneel"
            className="fixed inset-0 z-30 bg-slate-950/30 lg:hidden"
            onClick={() => {
              setFiltersOpen(false);
              setMonitorsOpen(false);
            }}
          />
        )}
      </div>
      <Toaster richColors position="top-right" />
    </TooltipProvider>
  );
}
