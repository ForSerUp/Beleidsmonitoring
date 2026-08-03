"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { AnalysisData } from "@/lib/types";
import { formatNumber } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const CHART_COLORS = [
  "#1d4ed8",
  "#0f766e",
  "#b45309",
  "#7c3aed",
  "#be123c",
  "#0369a1",
  "#4d7c0f",
  "#9333ea",
];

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
          {typeof entry.value === "number"
            ? formatNumber(entry.value)
            : entry.value}
        </p>
      ))}
    </div>
  );
}

export function AnalysisPanel({ analysis }: { analysis: AnalysisData }) {
  const trendUp = analysis.trendPercent >= 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Gemiddelde contextscore</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-blue-700">
              {analysis.averageContextScore}%
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">
              Over de huidige zoekresultaten
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Trend publicaties</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl tabular-nums">
              {trendUp ? (
                <TrendingUp className="h-5 w-5 text-emerald-600" />
              ) : (
                <TrendingDown className="h-5 w-5 text-red-600" />
              )}
              <span className={trendUp ? "text-emerald-700" : "text-red-700"}>
                {trendUp ? "+" : ""}
                {analysis.trendPercent}%
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">
              Recente weken t.o.v. eerdere periode
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Nieuwe hits op monitors</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-slate-900">
              {formatNumber(
                analysis.newDocumentsPerMonitor.reduce(
                  (sum, item) => sum + item.count,
                  0,
                ),
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-slate-500">
              Som van nieuwe matches per monitor
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Publicaties per week</CardTitle>
          <CardDescription>
            Volume van matchende documenten in de gekozen periode
          </CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          {analysis.publicationsPerWeek.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analysis.publicationsPerWeek}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip content={<ChartTooltip />} />
                <Bar
                  dataKey="count"
                  name="Publicaties"
                  fill="#1d4ed8"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Per organisatie</CardTitle>
            <CardDescription>Top organisaties in de resultaten</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {analysis.byOrganisation.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analysis.byOrganisation}
                  layout="vertical"
                  margin={{ left: 8, right: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    tick={{ fontSize: 10 }}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar
                    dataKey="count"
                    name="Documenten"
                    fill="#0f766e"
                    radius={[0, 6, 6, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Per documenttype</CardTitle>
            <CardDescription>Verdeling naar soort publicatie</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {analysis.byDocumentType.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analysis.byDocumentType}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={50}
                    outerRadius={90}
                    paddingAngle={2}
                  >
                    {analysis.byDocumentType.map((entry, index) => (
                      <Cell
                        key={entry.name}
                        fill={CHART_COLORS[index % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Meest voorkomende termen</CardTitle>
            <CardDescription>Matches in de huidige zoekset</CardDescription>
          </CardHeader>
          <CardContent>
            {analysis.topTerms.length === 0 ? (
              <EmptyChart />
            ) : (
              <ul className="space-y-2">
                {analysis.topTerms.map((item) => {
                  const max = analysis.topTerms[0]?.count || 1;
                  const width = Math.round((item.count / max) * 100);
                  return (
                    <li key={item.term} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">
                          {item.term}
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {formatNumber(item.count)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nieuwe documenten per monitor</CardTitle>
            <CardDescription>
              Openstaande nieuwe matches op uw monitors
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {analysis.newDocumentsPerMonitor.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.newDocumentsPerMonitor}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={60} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar
                    dataKey="count"
                    name="Nieuw"
                    fill="#b45309"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full min-h-32 items-center justify-center text-sm text-slate-500">
      Onvoldoende data voor deze grafiek
    </div>
  );
}
