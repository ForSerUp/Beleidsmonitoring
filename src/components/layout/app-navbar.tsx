"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { formatDistanceToNow, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  Bell,
  ChevronDown,
  CircleHelp,
  Database,
  LayoutList,
  LogOut,
  Newspaper,
  Settings,
  Sparkles,
  User,
} from "lucide-react";
import { APP_NAME, REGIONAL_SCOPES } from "@/lib/constants";
import { isDemoMode } from "@/lib/data/repository";
import { isGuestLiveMode } from "@/lib/supabase/config";
import {
  getCurrentUser,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/data/repository";
import { useLiveDocumentCount } from "@/lib/data/live-status";
import { signOutLive } from "@/lib/auth/session";
import { useDashboardStore } from "@/store/dashboard-store";
import { useCurrentMonitoringArea } from "@/lib/eu/use-monitoring-area";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AreaSwitcher } from "@/components/layout/area-switcher";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function AppNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const area = useCurrentMonitoringArea();
  const regionalScopeId = useDashboardStore((s) => s.regionalScopeId);
  const setRegionalScopeId = useDashboardStore((s) => s.setRegionalScopeId);
  const user = getCurrentUser();
  const liveDocumentCount = useLiveDocumentCount();

  const [notifVersion, setNotifVersion] = useState(0);
  const refreshNotifications = useCallback(
    () => setNotifVersion((v) => v + 1),
    [],
  );
  const notifications = useMemo(() => {
    void notifVersion;
    return listNotifications();
  }, [notifVersion]);
  const unread = notifications.filter((n) => n.status === "unread").length;
  const recentNotifications = notifications.slice(0, 8);

  const regionalScope =
    REGIONAL_SCOPES.find((item) => item.id === regionalScopeId) ??
    REGIONAL_SCOPES[0];

  return (
    <header className="sticky top-0 z-40 h-12 border-b border-black/15 bg-navy text-white">
      <div className="flex h-full items-center justify-between gap-3 px-3 lg:px-4">
        <div className="flex min-w-0 items-center gap-2 lg:gap-3">
          <Link
            href={area === "EU" ? "/monitoring/eu" : "/monitoring/nl"}
            className="flex items-center gap-2 shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-fu-green-600 text-xs font-bold text-fu-black">
              BM
            </span>
            <span className="hidden text-sm font-semibold sm:inline">
              {APP_NAME}
            </span>
          </Link>

          <AreaSwitcher />

          {area === "NL" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="hidden max-w-[180px] truncate text-white hover:bg-white/10 hover:text-white lg:inline-flex"
                >
                  <span className="truncate">{regionalScope.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel>Reikwijdte (NL)</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {REGIONAL_SCOPES.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    onClick={() => setRegionalScopeId(item.id)}
                  >
                    <div>
                      <div className="font-medium">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {item.description}
                      </div>
                    </div>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <nav className="hidden items-center gap-1 md:flex">
            <NavLink href="/lists" active={pathname.startsWith("/lists")}>
              <LayoutList className="h-3.5 w-3.5" />
              Lijsten
            </NavLink>
            <NavLink
              href="/assistant"
              active={pathname.startsWith("/assistant")}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Assistent
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          {liveDocumentCount > 0 && (
            <Badge
              variant="success"
              className="hidden items-center gap-1 border-emerald-300/40 bg-emerald-400/20 text-emerald-50 lg:inline-flex"
              title={`${liveDocumentCount} documenten in catalogus`}
            >
              <Database className="h-3 w-3" />
              {liveDocumentCount}
            </Badge>
          )}
          {isDemoMode() && (
            <Badge
              variant="warning"
              className="hidden lg:inline-flex border-amber-300/40 bg-amber-400/20 text-amber-50"
            >
              Demo
            </Badge>
          )}
          {isGuestLiveMode() && (
            <Badge
              variant="secondary"
              className="hidden lg:inline-flex border-sky-300/40 bg-sky-400/20 text-sky-50"
            >
              Gast
            </Badge>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10 hover:text-white"
            aria-label="Nieuws"
            onClick={() =>
              router.push("/assistant?q=Wat%20zijn%20de%20belangrijkste%20nieuwsontwikkelingen?")
            }
          >
            <Newspaper className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/10 hover:text-white"
            aria-label="Help"
            onClick={() => router.push("/assistant")}
          >
            <CircleHelp className="h-4 w-4" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="relative text-white hover:bg-white/10 hover:text-white"
                aria-label={`Notificaties${unread > 0 ? ` (${unread} ongelezen)` : ""}`}
              >
                <Bell className="h-4 w-4" />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold">
                    {unread}
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 text-slate-900">
              <div className="flex items-center justify-between px-2 py-1.5">
                <DropdownMenuLabel className="p-0 text-sm">
                  Notificaties
                </DropdownMenuLabel>
                {unread > 0 && (
                  <button
                    type="button"
                    className="text-xs font-medium text-blue-700 hover:underline"
                    onClick={() => {
                      markAllNotificationsRead();
                      refreshNotifications();
                    }}
                  >
                    Alles gelezen
                  </button>
                )}
              </div>
              <DropdownMenuSeparator />
              {recentNotifications.length === 0 ? (
                <p className="px-2 py-4 text-center text-sm text-slate-500">
                  Geen notificaties
                </p>
              ) : (
                <div className="max-h-80 space-y-0.5 overflow-y-auto">
                  {recentNotifications.map((notification) => (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => {
                        if (notification.status === "unread") {
                          markNotificationRead(notification.id);
                          refreshNotifications();
                        }
                      }}
                      className={cn(
                        "block w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-100",
                        notification.status === "unread" && "bg-blue-50/70",
                      )}
                    >
                      <div className="flex items-start gap-2">
                        {notification.status === "unread" && (
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {notification.title}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            {notification.message}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {formatDistanceToNow(
                              parseISO(notification.createdAt),
                              { addSuffix: true, locale: nl },
                            )}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="gap-2 text-white hover:bg-white/10 hover:text-white"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15">
                  <User className="h-3.5 w-3.5" />
                </span>
                <span className="hidden max-w-[120px] truncate text-sm lg:inline">
                  {user.fullName}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 sm:inline" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <div className="font-medium">{user.fullName}</div>
                <div className="text-xs font-normal text-slate-500">
                  {user.email}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => router.push("/admin/sources")}>
                <Settings className="mr-2 h-4 w-4" />
                Bronnenbeheer
              </DropdownMenuItem>
              {!isGuestLiveMode() && (
                <DropdownMenuItem
                  onClick={() => {
                    if (!isDemoMode()) {
                      void signOutLive();
                    }
                    router.push("/login");
                  }}
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Uitloggen
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}

function NavLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors",
        active ? "bg-white/15 text-white" : "text-white/85 hover:bg-white/10",
      )}
    >
      {children}
    </Link>
  );
}
