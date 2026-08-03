"use client";

import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CalendarClock, Gavel, TrendingUp } from "lucide-react";
import type { EuAnalysisData } from "@/lib/types";
import { formatNumber } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value?: number | string; name?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      {label && <p className="mb-1 font-medium text-slate-700">{label}</p>}
      {payload.map((entry, index) => (
        <p key={index} className="text-slate-600">
          {entry.name ? `${entry.name}: ` : ""}
          {typeof entry.value === "number" ? formatNumber(entry.value) : entry.value}
        </p>
      ))}
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full min-h-24 items-center justify-center text-sm text-slate-500">
      Onvoldoende data voor deze grafiek
    </div>
  );
}

export function EuAnalysisExtras({ analysis }: { analysis: EuAnalysisData }) {
  const router = useRouter();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Nieuwe dossiers per week</CardTitle>
            <CardDescription>Wetgevingsdossiers met een update in deze periode</CardDescription>
          </CardHeader>
          <CardContent className="h-56">
            {analysis.newDossiersPerWeek.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.newDossiersPerWeek}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="count" name="Dossiers" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Per bron</CardTitle>
            <CardDescription>Verdeling van resultaten naar officiële EU-bron</CardDescription>
          </CardHeader>
          <CardContent className="h-56">
            {analysis.bySource.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.bySource} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 10 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="count" name="Documenten" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Per wetgevingsfase</CardTitle>
            <CardDescription>Waar in het proces bevinden documenten zich</CardDescription>
          </CardHeader>
          <CardContent className="h-56">
            {analysis.byLegislativeStage.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.byLegislativeStage} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={160} tick={{ fontSize: 10 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="count" name="Documenten" fill="#7c3aed" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Per beleidsgebied</CardTitle>
            <CardDescription>Top beleidsgebieden in de resultaten</CardDescription>
          </CardHeader>
          <CardContent className="h-56">
            {analysis.byPolicyArea.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.byPolicyArea} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 10 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="count" name="Documenten" fill="#0f766e" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-amber-600" />
              Openstaande consultatiedeadlines
            </CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.openConsultationDeadlines.length === 0 ? (
              <p className="text-xs text-slate-500">Geen openstaande consultaties in deze selectie.</p>
            ) : (
              <ul className="space-y-2">
                {analysis.openConsultationDeadlines.map((item) => (
                  <li key={`${item.dossierId}-${item.deadline}`} className="text-xs">
                    <p className="font-medium text-slate-800 line-clamp-1">{item.title}</p>
                    <p className="text-amber-700">
                      Sluit {format(parseISO(item.deadline), "d MMM yyyy", { locale: nl })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Gavel className="h-4 w-4 text-indigo-600" />
              Geplande stemmingen
            </CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.scheduledVotes.length === 0 ? (
              <p className="text-xs text-slate-500">Geen geplande stemmingen bekend.</p>
            ) : (
              <ul className="space-y-2">
                {analysis.scheduledVotes.map((item) => (
                  <li key={`${item.dossierId}-${item.date}`}>
                    <button
                      type="button"
                      className="w-full text-left text-xs hover:text-indigo-700"
                      onClick={() => router.push(`/monitoring/eu/dossiers/${item.dossierId}`)}
                    >
                      <p className="font-medium text-slate-800 line-clamp-1">{item.title}</p>
                      <p className="text-slate-500">
                        {item.label} · {format(parseISO(item.date), "d MMM yyyy", { locale: nl })}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-emerald-600" />
              Meest actieve dossiers
            </CardTitle>
          </CardHeader>
          <CardContent>
            {analysis.mostActiveDossiers.length === 0 ? (
              <p className="text-xs text-slate-500">Nog geen dossieractiviteit bekend.</p>
            ) : (
              <ul className="space-y-2">
                {analysis.mostActiveDossiers.map((item) => (
                  <li key={item.dossierId}>
                    <button
                      type="button"
                      className="w-full text-left text-xs hover:text-indigo-700"
                      onClick={() => router.push(`/monitoring/eu/dossiers/${item.dossierId}`)}
                    >
                      <p className="font-medium text-slate-800 line-clamp-1">{item.title}</p>
                      <p className="text-slate-500">{item.eventCount} tijdlijngebeurtenissen</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
