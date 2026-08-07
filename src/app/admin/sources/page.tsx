"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl as nlLocale } from "date-fns/locale";
import {
  Globe2,
  Landmark,
  RefreshCw,
  Database,
  ExternalLink,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import type { DocumentSource, MonitoringArea, SourceSyncStatus } from "@/lib/types";
import { EU_SOURCE_URLS } from "@/lib/eu/constants";
import { getEuHistoryYears } from "@/lib/eu/history-config";
import { isAuthSkipped, isDemoMode, isEuDemoSeedEnabled, isGuestLiveMode } from "@/lib/supabase/config";
import {
  applySyncResponse,
  postSourceSync,
  refreshLiveCatalogIfNeeded,
} from "@/lib/sync/sync-client";
import {
  getLastAutoSyncAt,
  getAutoSyncErrors,
} from "@/lib/sync/auto-sync-storage";
import { isAutoSyncEnabled, getSyncIntervalHours } from "@/lib/sync/config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const statusLabel: Record<SourceSyncStatus["status"], string> = {
  idle: "Nog niet gesynchroniseerd",
  syncing: "Bezig",
  ok: "Actief",
  error: "Fout",
  disabled: "Uitgeschakeld",
  not_connected: "Niet verbonden",
};

const SOURCE_DOCS: Partial<Record<DocumentSource, string>> = {
  tweede_kamer: "https://opendata.tweedekamer.nl/",
  officiele_bekendmakingen: "https://repository.overheid.nl/sru",
  internetconsultatie: "https://www.internetconsultatie.nl/rest/openconsultaties/",
  rijksoverheid: "https://repository.overheid.nl/sru",
  eerste_kamer: "https://repository.overheid.nl/sru",
  bwb: "https://zoekservice.overheid.nl/sru/Search?operation=explain&version=2.0&x-connection=BWB",
  wetgevingskalender:
    "https://zoekservice.overheid.nl/sru/Search?operation=explain&version=1.2&x-connection=wgk",
  cvdr: "https://zoekservice.overheid.nl/sru/Search?x-connection=cvdr",
  open_raadsinformatie: "https://api.openraadsinformatie.nl/v1/elastic/",
  // EU API / machine-readable entry points (portal URLs live in EU_SOURCE_URLS)
  have_your_say:
    "https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives",
  eur_lex: "https://publications.europa.eu/webapi/rdf/sparql",
  cellar: "https://publications.europa.eu/webapi/rdf/sparql",
  official_journal: "https://publications.europa.eu/webapi/rdf/sparql",
  ep_open_data: "https://data.europarl.europa.eu/api/v2/",
  ep_legislative_observatory: "https://data.europarl.europa.eu/api/v2/procedures",
  commission_work_programme: "https://publications.europa.eu/webapi/rdf/sparql",
  council_register: "https://publications.europa.eu/webapi/rdf/sparql",
  delegated_acts_register: "https://publications.europa.eu/webapi/rdf/sparql",
  comitology_register: "https://publications.europa.eu/webapi/rdf/sparql",
};

interface SyncFeedCursorInfo {
  skiptoken: string | null;
  updatedAt: string | null;
  caughtUp: boolean;
  totalProcessed: number;
  lastPageEntries: number;
}

interface EuIngestionSummary {
  totalAccepted: number;
  totalRejected: number;
  totalDuplicates: number;
  linkedToDossierPct: number;
  oldestRecord: string | null;
  lastSyncAt: string | null;
}

interface CoverageMetrics {
  sourceId: string;
  upstreamTotal: number | null;
  rawRecords: number | null;
  canonicalDocuments: number | null;
  metadataCoverage: number | null | "unknown";
  textCoverage: number | null | "unknown";
  indexCoverage: number | null | "unknown";
  oldestSourceDate: string | null;
  newestSourceDate: string | null;
  checkpointCursor: string | null;
  checkpointWatermark: string | null;
  cursorLagHours: number | null;
  lastRunStatus: string | null;
  lastRunAt: string | null;
  lastError: string | null;
  knownLimits: string[];
  coverageContract: Record<string, unknown>;
  approvedForBackfill: boolean;
  enabled: boolean;
}

function formatPct(value: number | null | "unknown"): string {
  if (value === "unknown" || value == null) return "onbekend";
  return `${Math.round(value * 100)}%`;
}

export default function AdminSourcesPage() {
  const searchParams = useSearchParams();
  const [areaFilter, setAreaFilter] = useState<MonitoringArea>("NL");
  const [nlSources, setNlSources] = useState<SourceSyncStatus[]>([]);
  const [euSources, setEuSources] = useState<SourceSyncStatus[]>([]);
  const [euIngestion, setEuIngestion] = useState<EuIngestionSummary | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncFeedCursor, setSyncFeedCursor] =
    useState<SyncFeedCursorInfo | null>(null);
  const [lastAutoSyncAt, setLastAutoSyncAtState] = useState<string | null>(null);
  const [autoSyncErrors, setAutoSyncErrorsState] = useState<
    ReturnType<typeof getAutoSyncErrors>
  >([]);
  const [coverageBySource, setCoverageBySource] = useState<
    Record<string, CoverageMetrics>
  >({});
  const [archivePipelineEnabled, setArchivePipelineEnabled] = useState(false);

  const sources = areaFilter === "EU" ? euSources : nlSources;

  const refreshAutoSyncMeta = useCallback(() => {
    setLastAutoSyncAtState(getLastAutoSyncAt());
    setAutoSyncErrorsState(getAutoSyncErrors());
  }, []);

  const refreshStatuses = useCallback(async () => {
    const response = await fetch("/api/sources/sync");
    const data = (await response.json()) as {
      sources: SourceSyncStatus[];
      euSources?: SourceSyncStatus[];
      euIngestion?: EuIngestionSummary | null;
      syncFeedCursor?: SyncFeedCursorInfo | null;
      coverage?: CoverageMetrics[];
      archivePipelineEnabled?: boolean;
    };
    setNlSources(data.sources);
    setEuSources(data.euSources ?? []);
    setEuIngestion(data.euIngestion ?? null);
    setSyncFeedCursor(data.syncFeedCursor ?? null);
    setArchivePipelineEnabled(Boolean(data.archivePipelineEnabled));
    const map: Record<string, CoverageMetrics> = {};
    for (const row of data.coverage ?? []) {
      map[row.sourceId] = row;
    }
    setCoverageBySource(map);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshStatuses();
    refreshAutoSyncMeta();
    function handleAutoSyncUpdate() {
      refreshAutoSyncMeta();
    }
    window.addEventListener("bm:auto-sync-updated", handleAutoSyncUpdate);
    return () =>
      window.removeEventListener("bm:auto-sync-updated", handleAutoSyncUpdate);
  }, [refreshStatuses, refreshAutoSyncMeta]);

  useEffect(() => {
    const tab = searchParams.get("tab")?.toLowerCase();
    if (tab === "eu") setAreaFilter("EU");
  }, [searchParams]);

  async function handleSync(id: string, options?: { historical?: boolean; since?: string }) {
    const isEu = areaFilter === "EU";
    setSyncingId(id);
    const setSources = isEu ? setEuSources : setNlSources;
    setSources((prev) =>
      prev.map((source) =>
        source.id === id
          ? { ...source, status: "syncing", errorMessage: null }
          : source,
      ),
    );

    try {
      const data = await postSourceSync(id, options);
      const outcome = applySyncResponse(data, isEu ? "EU" : "NL");
      await refreshLiveCatalogIfNeeded({ persistWarning: data.persistWarning });

      toast.success(
        `${outcome.totalDocuments} documenten geladen` +
          (data.sampleTitles?.[0] ? `: “${data.sampleTitles[0]}”` : ""),
      );
      if (data.persistWarning) {
        toast.warning(
          `Niet opgeslagen in Supabase: ${data.persistWarning}. Documenten blijven beschikbaar in deze sessie — controleer of migraties 001/002 zijn uitgevoerd en of SUPABASE_SERVICE_ROLE_KEY is gezet.`,
        );
      } else if (!isEu && !isDemoMode() && !isAuthSkipped() && outcome.totalDocuments > 0) {
        toast.message("Opgeslagen in de gedeelde Supabase-database.");
      } else if ((isDemoMode() || isGuestLiveMode()) && outcome.totalDocuments > 0) {
        toast.message(
          isEu
            ? "EU-documenten opgeslagen in deze browser (lokale opslag)."
            : "Opgeslagen in deze browser (lokale opslag).",
        );
      }
      await refreshStatuses();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Synchronisatie mislukt";
      toast.error(message);
      setSources((prev) =>
        prev.map((source) =>
          source.id === id
            ? { ...source, status: "error", errorMessage: message }
            : source,
        ),
      );
    } finally {
      setSyncingId(null);
    }
  }

  async function handleSyncAll(options?: { historical?: boolean }) {
    const isEu = areaFilter === "EU";
    setSyncingId("all");
    try {
      const data = await postSourceSync(isEu ? "all_eu" : "all", options);
      const outcome = applySyncResponse(data, isEu ? "EU" : "NL");
      await refreshLiveCatalogIfNeeded({ persistWarning: data.persistWarning });

      toast.success(
        isEu
          ? `Alle gekoppelde EU-bronnen gesynchroniseerd (${outcome.totalDocuments} documenten).`
          : `Alle bronnen gesynchroniseerd (${outcome.totalDocuments} documenten).`,
      );
      if (data.persistWarning) {
        toast.warning(
          `Niet opgeslagen in Supabase: ${data.persistWarning}. Documenten blijven beschikbaar in deze sessie — controleer of migraties 001/002 zijn uitgevoerd en of SUPABASE_SERVICE_ROLE_KEY is gezet.`,
        );
      } else if (!isEu && !isDemoMode() && !isAuthSkipped() && outcome.totalDocuments > 0) {
        toast.message("Opgeslagen in de gedeelde Supabase-database.");
      } else if ((isDemoMode() || isGuestLiveMode()) && outcome.totalDocuments > 0) {
        toast.message(
          isEu
            ? "EU-documenten opgeslagen in deze browser (lokale opslag)."
            : "Opgeslagen in deze browser (lokale opslag).",
        );
      }
      await refreshStatuses();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Synchronisatie mislukt",
      );
    } finally {
      setSyncingId(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">Databronnen</h1>
            {isDemoMode() ? (
              <Badge variant="secondary" className="gap-1">
                <WifiOff className="h-3 w-3" />
                Demo-modus
              </Badge>
            ) : isGuestLiveMode() ? (
              <Badge variant="secondary" className="gap-1">
                <Wifi className="h-3 w-3" />
                Gastmodus
              </Badge>
            ) : (
              <Badge variant="success" className="gap-1">
                <Wifi className="h-3 w-3" />
                Supabase live
              </Badge>
            )}
          </div>
          <p className="text-sm text-slate-500">
            {areaFilter === "EU"
              ? isEuDemoSeedEnabled()
                ? "Overzicht van Europese bronkoppelingen. EU-monitoring toont demonstratiedata."
                : "Live EU-bronnen worden automatisch dagelijks gesynchroniseerd; handmatig syncen kan hieronder."
              : "Live koppelingen met open overheids-API's. NL- en EU-bronnen worden automatisch dagelijks gesynchroniseerd."}
            {(areaFilter === "NL" || areaFilter === "EU") &&
              (isDemoMode() || isGuestLiveMode()
                ? " Documenten blijven bewaard in deze browser (lokale opslag, geen inlog nodig)."
                : " Documenten en EU-dossiers worden opgeslagen in de gedeelde Supabase-database.")}
          </p>
          {isAutoSyncEnabled() && (
            <p className="mt-1 text-xs text-slate-500">
              Automatische sync: elke {getSyncIntervalHours()} uur · laatste run:{" "}
              {lastAutoSyncAt
                ? format(parseISO(lastAutoSyncAt), "d MMM yyyy HH:mm", {
                    locale: nlLocale,
                  })
                : "nog niet (start na laden van de app)"}
              {autoSyncErrors.length > 0 &&
                ` · ${autoSyncErrors.length} bronfout(en) bij laatste auto-sync`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Monitoringsgebied"
            className="flex items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5"
          >
            {(
              [
                ["NL", "Nederland", Landmark],
                ["EU", "Europese Unie", Globe2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={areaFilter === id}
                onClick={() => setAreaFilter(id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm",
                  areaFilter === id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <Button
            onClick={() => void handleSyncAll()}
            disabled={syncingId !== null}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingId === "all" ? "animate-spin" : ""}`}
            />
            {areaFilter === "EU" ? "Alle EU-bronnen sync" : "Alles synchroniseren"}
          </Button>
        </div>
      </div>

      {areaFilter === "EU" && (
        <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          {isEuDemoSeedEnabled() ? (
            <>
              Europese bronnen zijn voorbereid als placeholders. Documenten op{" "}
              <strong>/monitoring/eu</strong> komen uit de ingebouwde demo-seed totdat live
              koppelingen (EUR-Lex, Have Your Say, enz.) zijn geïmplementeerd.
            </>
          ) : (
            <>
              Tien EU-bronnen zijn gekoppeld (EP Open Data, Cellar SPARQL, Have Your Say, enz.).
              Standaard sync: laatste ~2 jaar; priority-bronnen tot ~15 pagina&apos;s, proxies lager.
              Historische sync via knop hieronder of{" "}
              <code className="rounded bg-indigo-100 px-1">EU_HISTORY_YEARS</code> /{" "}
              <code className="rounded bg-indigo-100 px-1">EU_SYNC_HISTORICAL_MAX_PAGES</code> in .env.
              Resultaten op <strong>/monitoring/eu</strong>.
            </>
          )}
        </p>
      )}

      {areaFilter === "EU" && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={syncingId !== null}
            onClick={() => void handleSyncAll({ historical: true })}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingId === "all" ? "animate-spin" : ""}`}
            />
            Historische sync
            {getEuHistoryYears() > 0 ? ` (${getEuHistoryYears()} jr)` : ""}
          </Button>
          <p className="text-xs text-slate-500">
            Bounded diepte: priority tot 20 pagina&apos;s, standaard 12, proxy 5 · hard cap 20
            (env <code>EU_SYNC_HARD_MAX_PAGES</code>) · override met{" "}
            <code>EU_HISTORY_YEARS=5</code> of POST <code>maxPages</code> / <code>since</code>
          </p>
        </div>
      )}

      {areaFilter === "EU" && euIngestion && euIngestion.totalAccepted + euIngestion.totalRejected > 0 && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          Laatste ingestie (sessie):{" "}
          <strong>{euIngestion.totalAccepted}</strong> geaccepteerd ·{" "}
          <strong>{euIngestion.totalRejected}</strong> afgewezen ·{" "}
          <strong>{euIngestion.totalDuplicates}</strong> duplicaten ·{" "}
          <strong>{euIngestion.linkedToDossierPct}%</strong> gekoppeld aan dossier
          {euIngestion.oldestRecord && (
            <>
              {" "}
              · oudste record{" "}
              {format(parseISO(euIngestion.oldestRecord), "d MMM yyyy", {
                locale: nlLocale,
              })}
            </>
          )}
        </p>
      )}

      {areaFilter === "NL" && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          Archiefpipeline:{" "}
          <strong>{archivePipelineEnabled ? "aan" : "uit"}</strong>
          {" · "}
          Cron: dagelijks incrementele sync (05:00 UTC) + extract-batch.
          {" · "}
          Historische backfill (2 jaar):{" "}
          <code className="rounded bg-slate-100 px-1">scripts/run-2year-backfill.mts</code>
          {" · "}
          Zoeken met tekst gebruikt archief-FTS wanneer de pipeline aan staat.
          Coverage toont “onbekend” zonder upstream total — nooit stilzwijgend 100%.
        </p>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Bronstatus laden…</p>
      ) : (
        <div className="grid gap-3">
          {sources.map((source) => {
            const euUrl =
              areaFilter === "EU"
                ? EU_SOURCE_URLS[source.id as keyof typeof EU_SOURCE_URLS]
                : undefined;
            const docUrl = SOURCE_DOCS[source.id] ?? euUrl;
            const isEuConnected =
              areaFilter === "EU" && source.status !== "not_connected";
            const isEuPlaceholder =
              areaFilter === "EU" && source.status === "not_connected";

            return (
            <Card key={source.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2">
                    <Database className={cn("h-4 w-4", isEuPlaceholder ? "text-indigo-700" : "text-blue-700")} />
                    {source.name}
                  </CardTitle>
                  <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                    <Badge
                      variant={
                        source.status === "ok"
                          ? "success"
                          : source.status === "error"
                            ? "warning"
                            : source.status === "not_connected"
                              ? "secondary"
                              : "secondary"
                      }
                    >
                      {statusLabel[source.status]}
                    </Badge>
                    {source.documentCount > 0 && (
                      <span>
                        {source.documentCount} document
                        {source.documentCount === 1 ? "" : "en"}
                        {isEuDemoSeedEnabled() && isEuPlaceholder ? " (demo)" : ""}
                      </span>
                    )}
                    {source.reliability && (
                      <Badge
                        variant={
                          source.reliability === "partial" ||
                          source.reliability === "low"
                            ? "warning"
                            : "secondary"
                        }
                      >
                        {source.reliability === "partial"
                          ? "proxy / gedeeltelijk"
                          : source.reliability}
                      </Badge>
                    )}
                    {source.accessMethod && (
                      <span className="font-mono text-[10px]">{source.accessMethod}</span>
                    )}
                    {(areaFilter === "NL" || isEuConnected) && (
                      <span>
                        Laatste sync:{" "}
                        {source.lastSyncedAt
                          ? format(
                              parseISO(source.lastSyncedAt),
                              "d MMM yyyy HH:mm",
                              { locale: nlLocale },
                            )
                          : "nog niet"}
                      </span>
                    )}
                    {docUrl && (
                      <a
                        href={docUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        {isEuPlaceholder ? "Bron" : "API"}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                {(areaFilter === "NL" || isEuConnected) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={syncingId === source.id || syncingId === "all"}
                  onClick={() => void handleSync(source.id)}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      syncingId === source.id ? "animate-spin" : ""
                    }`}
                  />
                  Nu synchroniseren
                </Button>
                )}
              </CardHeader>
              {source.connectionNote && (
                <CardContent>
                  <p className="rounded-xl bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                    {source.connectionNote}
                  </p>
                </CardContent>
              )}
              {source.id === "tweede_kamer" && syncFeedCursor && areaFilter === "NL" && (
                <CardContent>
                  <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-900">
                    SyncFeed-cursor (incrementeel):{" "}
                    {syncFeedCursor.skiptoken ?? "0"} · verwerkt{" "}
                    {syncFeedCursor.totalProcessed} entries ·{" "}
                    {syncFeedCursor.caughtUp
                      ? "volledig bijgewerkt"
                      : "meer pagina’s te verwerken"}
                    {syncFeedCursor.updatedAt &&
                      ` · bijgewerkt ${format(
                        parseISO(syncFeedCursor.updatedAt),
                        "d MMM yyyy HH:mm",
                        { locale: nlLocale },
                      )}`}
                  </p>
                </CardContent>
              )}
              {areaFilter === "NL" && coverageBySource[source.id] && (
                <CardContent className="space-y-2">
                  {(() => {
                    const c = coverageBySource[source.id];
                    return (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <p className="font-medium text-slate-900">Coverage</p>
                        <p className="mt-1">
                          Docs: {c.canonicalDocuments ?? "—"}
                          {c.upstreamTotal != null
                            ? ` · upstream: ${c.upstreamTotal}`
                            : " · upstream: onbekend"}
                          {c.rawRecords != null ? ` · raw: ${c.rawRecords}` : ""}
                        </p>
                        <p>
                          Metadata {formatPct(c.metadataCoverage)} · tekst{" "}
                          {formatPct(c.textCoverage)} · index{" "}
                          {formatPct(c.indexCoverage)}
                        </p>
                        {(c.oldestSourceDate || c.newestSourceDate) && (
                          <p>
                            Periode:{" "}
                            {c.oldestSourceDate
                              ? format(parseISO(c.oldestSourceDate), "d MMM yyyy", {
                                  locale: nlLocale,
                                })
                              : "?"}{" "}
                            –{" "}
                            {c.newestSourceDate
                              ? format(parseISO(c.newestSourceDate), "d MMM yyyy", {
                                  locale: nlLocale,
                                })
                              : "?"}
                          </p>
                        )}
                        {c.checkpointCursor && (
                          <p className="font-mono text-[10px]">
                            Checkpoint: {c.checkpointCursor}
                            {c.cursorLagHours != null
                              ? ` · lag ${c.cursorLagHours.toFixed(1)}u`
                              : ""}
                          </p>
                        )}
                        {c.lastRunStatus && (
                          <p>
                            Laatste archief-run: {c.lastRunStatus}
                            {c.lastRunAt
                              ? ` · ${format(parseISO(c.lastRunAt), "d MMM HH:mm", {
                                  locale: nlLocale,
                                })}`
                              : ""}
                            {c.approvedForBackfill ? " · backfill goedgekeurd" : ""}
                          </p>
                        )}
                        {c.knownLimits.length > 0 && (
                          <ul className="mt-1 list-inside list-disc text-slate-500">
                            {c.knownLimits.slice(0, 3).map((limit) => (
                              <li key={limit}>{limit}</li>
                            ))}
                          </ul>
                        )}
                        {c.coverageContract &&
                          Object.keys(c.coverageContract).length > 0 && (
                            <p className="mt-1 text-slate-500">
                              Contract:{" "}
                              {typeof c.coverageContract.collection === "string"
                                ? c.coverageContract.collection
                                : typeof c.coverageContract.note === "string"
                                  ? c.coverageContract.note
                                  : "zie registry"}
                            </p>
                          )}
                        {c.lastError && (
                          <p className="mt-1 text-amber-800">{c.lastError}</p>
                        )}
                      </div>
                    );
                  })()}
                </CardContent>
              )}
              {source.errorMessage && (
                <CardContent>
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {source.errorMessage}
                  </p>
                </CardContent>
              )}
            </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
