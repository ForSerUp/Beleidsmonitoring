"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl as nlLocale } from "date-fns/locale";
import {
  Bell,
  Copy,
  Globe2,
  Landmark,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  createNotification,
  deleteMonitor,
  duplicateMonitor,
  listMonitors,
  pauseMonitor,
  resumeMonitor,
  runMonitor,
} from "@/lib/data/repository";
import { getMonitorArea } from "@/lib/eu/constants";
import { runEuMonitor } from "@/lib/eu/search";
import {
  deleteEuMonitor,
  duplicateEuMonitor,
  getEuMonitors,
  pauseEuMonitor,
  resumeEuMonitor,
} from "@/lib/eu/store";
import { notifyByEmail } from "@/lib/notifications/client";
import type { Monitor, MonitoringArea, NotificationFrequency } from "@/lib/types";
import { useDashboardStore } from "@/store/dashboard-store";
import { useEuDashboardStore } from "@/store/eu-dashboard-store";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MonitorFormDialog } from "@/components/monitors/monitor-form-dialog";
import { EuMonitorFormDialog } from "@/components/eu/eu-monitor-form-dialog";

const FREQUENCY_LABEL: Record<NotificationFrequency, string> = {
  direct: "Direct",
  daily: "Dagelijks",
  weekly: "Wekelijks",
  none: "Geen meldingen",
};

type MonitorScope = "current" | "all";

/**
 * Single "Mijn monitors" column shared by both the NL and EU dashboards
 * (per spec: "Behoud de bestaande kolom Mijn monitors"). `area` is the
 * dashboard this instance is mounted in — it decides which "Nieuw" dialog
 * opens and which store drives the mobile open/close + selection state.
 * Monitors always dispatch CRUD/run actions to *their own* backend
 * (NL → `@/lib/data/repository`, EU → `@/lib/eu/store`) regardless of the
 * current dashboard, and clicking one always navigates to *its* area — a
 * monitor must never silently apply filters from the wrong area.
 */
export function MonitorsSidebar({
  area = "NL",
  className,
}: {
  area?: MonitoringArea;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isEu = area === "EU";

  const nlMonitorsOpen = useDashboardStore((s) => s.monitorsOpen);
  const setNlMonitorsOpen = useDashboardStore((s) => s.setMonitorsOpen);
  const nlMonitorStatusFilter = useDashboardStore((s) => s.monitorStatusFilter);
  const setNlMonitorStatusFilter = useDashboardStore(
    (s) => s.setMonitorStatusFilter,
  );
  const nlSelectedMonitorId = useDashboardStore((s) => s.selectedMonitorId);
  const setNlSelectedMonitorId = useDashboardStore(
    (s) => s.setSelectedMonitorId,
  );

  const euMonitorsOpen = useEuDashboardStore((s) => s.monitorsOpen);
  const setEuMonitorsOpen = useEuDashboardStore((s) => s.setMonitorsOpen);
  const euMonitorStatusFilter = useEuDashboardStore(
    (s) => s.monitorStatusFilter,
  );
  const setEuMonitorStatusFilter = useEuDashboardStore(
    (s) => s.setMonitorStatusFilter,
  );
  const euSelectedMonitorId = useEuDashboardStore((s) => s.selectedMonitorId);
  const setEuSelectedMonitorId = useEuDashboardStore(
    (s) => s.setSelectedMonitorId,
  );

  const monitorsOpen = isEu ? euMonitorsOpen : nlMonitorsOpen;
  const setMonitorsOpen = isEu ? setEuMonitorsOpen : setNlMonitorsOpen;
  const monitorStatusFilter = isEu
    ? euMonitorStatusFilter
    : nlMonitorStatusFilter;
  const setMonitorStatusFilter = isEu
    ? setEuMonitorStatusFilter
    : setNlMonitorStatusFilter;
  const selectedMonitorId = isEu ? euSelectedMonitorId : nlSelectedMonitorId;
  const setSelectedMonitorId = isEu
    ? setEuSelectedMonitorId
    : setNlSelectedMonitorId;

  const [version, setVersion] = useState(0);
  const [scope, setScope] = useState<MonitorScope>("current");
  const [formTarget, setFormTarget] = useState<{
    open: boolean;
    area: MonitoringArea;
    monitor: Monitor | null;
  }>({ open: false, area, monitor: null });
  const [deleteTarget, setDeleteTarget] = useState<Monitor | null>(null);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const monitors = useMemo(() => {
    void version;
    const nlMonitors = listMonitors();
    const euMonitors = getEuMonitors();
    return [...nlMonitors, ...euMonitors].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }, [version]);

  const filtered = useMemo(() => {
    let list =
      scope === "current"
        ? monitors.filter((m) => getMonitorArea(m) === area)
        : monitors;
    if (monitorStatusFilter === "active") {
      list = list.filter((m) => m.isActive);
    } else if (monitorStatusFilter === "paused") {
      list = list.filter((m) => !m.isActive);
    }
    return list;
  }, [monitorStatusFilter, area, monitors, scope]);

  function openCreate() {
    setFormTarget({ open: true, area, monitor: null });
  }

  function openEdit(monitor: Monitor) {
    setFormTarget({ open: true, area: getMonitorArea(monitor), monitor });
  }

  function handleApply(monitor: Monitor) {
    const targetArea = getMonitorArea(monitor);
    if (targetArea === "EU") {
      useEuDashboardStore.getState().applyMonitor(monitor);
      if (!pathname?.startsWith("/monitoring/eu")) router.push("/monitoring/eu");
    } else {
      useDashboardStore.getState().applyMonitor(monitor);
      if (!pathname?.startsWith("/monitoring/nl")) router.push("/monitoring/nl");
    }
  }

  function handleRun(monitor: Monitor) {
    const targetArea = getMonitorArea(monitor);
    const updated =
      targetArea === "EU" ? runEuMonitor(monitor.id) : runMonitor(monitor.id);
    if (!updated) return;

    const newMatches = updated.newMatchCount;
    toast.success(
      newMatches > 0
        ? `Monitor "${monitor.name}" uitgevoerd — ${newMatches} nieuwe match(es)`
        : `Monitor "${monitor.name}" uitgevoerd — geen nieuwe matches`,
    );

    if (newMatches > 0) {
      createNotification({
        monitorId: updated.id,
        type: "monitor_match",
        title: `Nieuwe match${newMatches > 1 ? "es" : ""}: ${updated.name}`,
        message: `Er ${newMatches === 1 ? "is" : "zijn"} ${newMatches} nieuw${
          newMatches === 1 ? "" : "e"
        } document(en) gevonden voor monitor "${updated.name}" (${targetArea}).`,
      });

      if (
        updated.notificationEmail &&
        (updated.notificationChannel === "email" || updated.notificationChannel === "both")
      ) {
        void notifyByEmail({
          to: updated.notificationEmail,
          subject: `Beleidsmonitor: ${newMatches} nieuwe match(es) voor "${updated.name}"`,
          message: `Uw monitor "${updated.name}" heeft ${newMatches} nieuw(e) document(en) gevonden.\n\nZoekopdracht: ${updated.query}`,
        }).then((result) => {
          if (result.simulated) {
            toast.message("E-mail gesimuleerd (geen RESEND_API_KEY/SMTP ingesteld).");
          } else if (result.sent) {
            toast.message("E-mailmelding verzonden.");
          }
        });
      }
    }

    refresh();
  }

  function handleDuplicate(monitor: Monitor) {
    const copy =
      getMonitorArea(monitor) === "EU"
        ? duplicateEuMonitor(monitor.id)
        : duplicateMonitor(monitor.id);
    if (copy) {
      toast.success("Monitor gedupliceerd");
      refresh();
    }
  }

  function handleTogglePause(monitor: Monitor) {
    const isEuMonitor = getMonitorArea(monitor) === "EU";
    if (monitor.isActive) {
      isEuMonitor ? pauseEuMonitor(monitor.id) : pauseMonitor(monitor.id);
      toast.message("Monitor gepauzeerd");
    } else {
      isEuMonitor ? resumeEuMonitor(monitor.id) : resumeMonitor(monitor.id);
      toast.success("Monitor hervat");
    }
    refresh();
  }

  function handleDelete(monitor: Monitor) {
    if (getMonitorArea(monitor) === "EU") {
      deleteEuMonitor(monitor.id);
    } else {
      deleteMonitor(monitor.id);
    }
    if (selectedMonitorId === monitor.id) {
      setSelectedMonitorId(null);
    }
    toast.success("Monitor verwijderd");
    setDeleteTarget(null);
    refresh();
  }

  const content = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="border-b border-slate-100 px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Monitors</h2>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={cn("h-8 px-2", isEu ? "text-indigo-700" : "text-blue-700")}
              onClick={openCreate}
            >
              <Plus className="h-3.5 w-3.5" />
              Nieuw
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMonitorsOpen(false)}
              aria-label="Sluit monitors"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {(
            [
              ["all", "Alles"],
              ["active", "Actief"],
              ["paused", "Pauze"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                monitorStatusFilter === id
                  ? "bg-slate-900 text-white"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
              )}
              onClick={() => setMonitorStatusFilter(id)}
            >
              {label}
            </button>
          ))}
          <span className="mx-1 w-px self-stretch bg-slate-200" />
          {(
            [
              ["current", isEu ? "Europese Unie" : "Nederland"],
              ["all", "Alle monitors"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                scope === id
                  ? "bg-slate-900 text-white"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
              )}
              onClick={() => setScope(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {filtered.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-slate-500">
            Geen monitors in deze weergave.
          </p>
        ) : (
          filtered.map((monitor) => {
            const monitorArea = getMonitorArea(monitor);
            const selected = selectedMonitorId === monitor.id;
            return (
              <div
                key={monitor.id}
                role="button"
                tabIndex={0}
                onClick={() => handleApply(monitor)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleApply(monitor);
                  }
                }}
                className={cn(
                  "group w-full rounded-xl px-3 py-2.5 text-left transition-colors",
                  selected ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-slate-50",
                  !monitor.isActive && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Badge
                        className={cn(
                          "shrink-0 gap-1 border-0 px-1.5 py-0 text-[10px] font-semibold text-white",
                          monitorArea === "EU" ? "bg-indigo-600" : "bg-blue-700",
                        )}
                      >
                        {monitorArea === "EU" ? (
                          <Globe2 className="h-2.5 w-2.5" />
                        ) : (
                          <Landmark className="h-2.5 w-2.5" />
                        )}
                        {monitorArea}
                      </Badge>
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {monitor.name}
                      </p>
                      {monitor.newMatchCount > 0 && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900">
                          {monitor.newMatchCount}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] uppercase tracking-wide text-slate-400">
                      {FREQUENCY_LABEL[monitor.notificationFrequency]}
                      {!monitor.isActive ? " · gepauzeerd" : ""}
                      {monitor.lastCheckedAt
                        ? ` · ${format(parseISO(monitor.lastCheckedAt), "d MMM", { locale: nlLocale })}`
                        : ""}
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Acties voor ${monitor.name}`}
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenuItem onClick={() => handleRun(monitor)}>
                        <Play className="mr-2 h-4 w-4" />
                        Nu uitvoeren
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openEdit(monitor)}>
                        <Bell className="mr-2 h-4 w-4" />
                        Bewerken / meldingen
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleDuplicate(monitor)}>
                        <Copy className="mr-2 h-4 w-4" />
                        Dupliceren
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleTogglePause(monitor)}>
                        {monitor.isActive ? (
                          <>
                            <Pause className="mr-2 h-4 w-4" />
                            Pauzeren
                          </>
                        ) : (
                          <>
                            <Play className="mr-2 h-4 w-4" />
                            Hervatten
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-red-600 focus:text-red-700"
                        onClick={() => setDeleteTarget(monitor)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Verwijderen
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            );
          })
        )}
      </div>

      {formTarget.area === "EU" ? (
        <EuMonitorFormDialog
          open={formTarget.open}
          onOpenChange={(open) => {
            setFormTarget((prev) => ({ ...prev, open }));
            if (!open) refresh();
          }}
          monitor={formTarget.monitor}
        />
      ) : (
        <MonitorFormDialog
          open={formTarget.open}
          onOpenChange={(open) => {
            setFormTarget((prev) => ({ ...prev, open }));
            if (!open) refresh();
          }}
          monitor={formTarget.monitor}
        />
      )}

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Monitor verwijderen?</AlertDialogTitle>
            <AlertDialogDescription>
              Weet u zeker dat u “{deleteTarget?.name}” wilt verwijderen? Dit kan
              niet ongedaan worden gemaakt.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuleren</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => deleteTarget && handleDelete(deleteTarget)}
            >
              Verwijderen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          "hidden h-full min-h-0 flex-col overflow-hidden border-l border-slate-200 bg-white lg:flex",
          className,
        )}
      >
        {content}
      </aside>
      <aside
        className={cn(
          "fixed inset-y-0 right-0 z-40 flex h-full w-[min(100%,22rem)] flex-col overflow-hidden border-l border-slate-200 bg-white shadow-xl transition-transform duration-200 lg:hidden",
          monitorsOpen ? "translate-x-0" : "translate-x-full",
        )}
        aria-hidden={!monitorsOpen}
      >
        {content}
      </aside>
    </>
  );
}
