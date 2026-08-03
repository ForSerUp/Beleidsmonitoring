"use client";

import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { CheckCircle2, Circle, Clock, XCircle } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { VotingResult, VotingStatus } from "@/lib/types";
import { cn, formatNumber } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

const STATUS_LABEL: Record<VotingStatus, string> = {
  aangenomen: "Aangenomen",
  verworpen: "Verworpen",
  in_behandeling: "In behandeling",
  onbekend: "Onbekend",
};

const STATUS_STYLE: Record<VotingStatus, string> = {
  aangenomen: "bg-emerald-100 text-emerald-800 border-emerald-200",
  verworpen: "bg-red-100 text-red-800 border-red-200",
  in_behandeling: "bg-amber-100 text-amber-900 border-amber-200",
  onbekend: "bg-slate-100 text-slate-700 border-slate-200",
};

function StatusIcon({ status }: { status: VotingStatus }) {
  if (status === "aangenomen") {
    return <CheckCircle2 className="h-4 w-4" />;
  }
  if (status === "verworpen") {
    return <XCircle className="h-4 w-4" />;
  }
  if (status === "in_behandeling") {
    return <Clock className="h-4 w-4" />;
  }
  return <Circle className="h-4 w-4" />;
}

function DonutTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value?: number | string; name?: string }>;
}) {
  if (!active || !payload?.length) return null;
  const entry = payload[0];
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="text-slate-600">
        {entry.name}: {formatNumber(Number(entry.value ?? 0))} zetels
      </p>
    </div>
  );
}

function formatEventDate(value: string): string {
  try {
    return format(parseISO(value), "d MMM yyyy", { locale: nl });
  } catch {
    return value;
  }
}

export function VotingPanelSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-40" />
      </CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </CardContent>
    </Card>
  );
}

export function VotingPanel({ voting }: { voting: VotingResult }) {
  const total = voting.forCount + voting.againstCount + voting.abstainCount;

  const chartData = useMemo(
    () =>
      [
        { name: "Voor", value: voting.forCount, color: "#16a34a" },
        { name: "Tegen", value: voting.againstCount, color: "#dc2626" },
        { name: "Niet deelgenomen", value: voting.abstainCount, color: "#94a3b8" },
      ].filter((entry) => entry.value > 0),
    [voting.forCount, voting.againstCount, voting.abstainCount],
  );

  const sortedParties = useMemo(
    () =>
      [...voting.parties].sort((a, b) => {
        const order = { for: 0, against: 1, abstain: 2 } as const;
        return order[a.side] - order[b.side] || b.seats - a.seats;
      }),
    [voting.parties],
  );

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Stemuitslag</CardTitle>
          <CardDescription>
            {voting.source === "live"
              ? "Live stemuitslag via Tweede Kamer open data"
              : "Voorbeeld-stemuitslag (demo) — live data niet beschikbaar"}
          </CardDescription>
        </div>
        <Badge
          variant="outline"
          className={cn("gap-1.5 whitespace-nowrap", STATUS_STYLE[voting.status])}
        >
          <StatusIcon status={voting.status} />
          {STATUS_LABEL[voting.status]}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-5">
        {voting.events && voting.events.length > 0 && (
          <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
            {voting.events.map((event, index) => (
              <li key={index} className="relative text-xs text-slate-600">
                <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-600" />
                <span className="font-medium text-slate-800">{event.label}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                {formatEventDate(event.date)}
              </li>
            ))}
          </ol>
        )}

        {total > 0 ? (
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <div className="mx-auto h-32 w-32 sm:mx-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={38}
                    outerRadius={60}
                    paddingAngle={2}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<DonutTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-3 gap-2 self-center text-center">
              <div className="rounded-xl bg-emerald-50 px-2 py-2.5">
                <p className="text-lg font-semibold tabular-nums text-emerald-700">
                  {formatNumber(voting.forCount)}
                </p>
                <p className="text-[11px] text-emerald-700/80">Voor</p>
              </div>
              <div className="rounded-xl bg-red-50 px-2 py-2.5">
                <p className="text-lg font-semibold tabular-nums text-red-700">
                  {formatNumber(voting.againstCount)}
                </p>
                <p className="text-[11px] text-red-700/80">Tegen</p>
              </div>
              <div className="rounded-xl bg-slate-100 px-2 py-2.5">
                <p className="text-lg font-semibold tabular-nums text-slate-700">
                  {formatNumber(voting.abstainCount)}
                </p>
                <p className="text-[11px] text-slate-500">Niet deelgenomen</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            Er is nog geen stemming geregistreerd voor dit dossier.
          </p>
        )}

        {sortedParties.length > 0 && (
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Per fractie
            </h4>
            <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {sortedParties.map((party) => (
                <li
                  key={party.party}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs",
                    party.side === "for" &&
                      "border-emerald-200 bg-emerald-50 text-emerald-800",
                    party.side === "against" &&
                      "border-red-200 bg-red-50 text-red-800",
                    party.side === "abstain" &&
                      "border-slate-200 bg-slate-50 text-slate-600",
                  )}
                >
                  <span className="truncate font-medium">{party.party}</span>
                  <span className="tabular-nums">{party.seats}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
