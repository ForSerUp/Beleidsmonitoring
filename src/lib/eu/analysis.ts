import { eachWeekOfInterval, format, parseISO, startOfWeek } from "date-fns";
import { nl } from "date-fns/locale";
import { LEGISLATIVE_STAGE_LABELS, EU_SOURCE_LABELS } from "@/lib/eu/constants";
import type {
  EuAnalysisData,
  LegislativeDossier,
  Monitor,
  SearchResult,
} from "@/lib/types";

/**
 * EU-only analysis extras — deadlines, votes, dossier velocity, source/stage
 * breakdowns — layered on top of the generic `buildAnalysis()` (which
 * already covers publications/week, per-organisation, per-document-type,
 * top terms and average context score for the current EU result set).
 */
export function buildEuAnalysisExtras(
  results: SearchResult[],
  dossiers: LegislativeDossier[],
  monitors: Monitor[],
): EuAnalysisData {
  const bySource = new Map<string, number>();
  const byStage = new Map<string, number>();
  const byPolicyArea = new Map<string, number>();
  const byWeek = new Map<string, number>();

  for (const result of results) {
    const doc = result.document;
    const sourceLabel =
      EU_SOURCE_LABELS[doc.source as keyof typeof EU_SOURCE_LABELS] ??
      doc.source;
    bySource.set(sourceLabel, (bySource.get(sourceLabel) ?? 0) + 1);
    if (doc.legislativeStage) {
      const label = LEGISLATIVE_STAGE_LABELS[doc.legislativeStage];
      byStage.set(label, (byStage.get(label) ?? 0) + 1);
    }
    for (const topic of doc.topics) {
      byPolicyArea.set(topic, (byPolicyArea.get(topic) ?? 0) + 1);
    }
  }

  const now = new Date();
  const dossierWeeks = new Map<string, number>();
  for (const dossier of dossiers) {
    const weekStart = format(
      startOfWeek(parseISO(dossier.updatedAt), { weekStartsOn: 1 }),
      "yyyy-MM-dd",
    );
    dossierWeeks.set(weekStart, (dossierWeeks.get(weekStart) ?? 0) + 1);
  }
  if (dossiers.length > 0) {
    const dates = dossiers.map((d) => parseISO(d.updatedAt));
    const start = new Date(Math.min(...dates.map((d) => d.getTime())));
    const weeks = eachWeekOfInterval(
      { start, end: now },
      { weekStartsOn: 1 },
    );
    for (const week of weeks) {
      const key = format(week, "yyyy-MM-dd");
      if (!dossierWeeks.has(key)) dossierWeeks.set(key, 0);
    }
  }

  void byWeek; // reserved for future weekly-new-documents breakdown by source

  const newDossiersPerWeek = [...dossierWeeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, count]) => ({
      week: format(parseISO(week), "d MMM", { locale: nl }),
      count,
    }));

  const openConsultationDeadlines = results
    .filter(
      (r) =>
        r.document.consultationDeadline &&
        parseISO(r.document.consultationDeadline) >= now,
    )
    .map((r) => ({
      dossierId: r.document.dossierId ?? r.document.id,
      title: r.document.titleNl ?? r.document.title,
      deadline: r.document.consultationDeadline as string,
    }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, 8);

  const scheduledVotes = dossiers
    .filter((d) => d.nextDeadline && parseISO(d.nextDeadline) >= now)
    .map((d) => ({
      dossierId: d.id,
      title: d.titleNl ?? d.title,
      date: d.nextDeadline as string,
      label: d.nextDeadlineLabel ?? "Volgende mijlpaal",
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);

  const mostActiveDossiers = [...dossiers]
    .map((d) => ({
      dossierId: d.id,
      title: d.titleNl ?? d.title,
      eventCount: d.timeline.length,
    }))
    .sort((a, b) => b.eventCount - a.eventCount)
    .slice(0, 6);

  const averageContextScore =
    results.length === 0
      ? 0
      : Math.round(
          results.reduce((sum, r) => sum + r.contextScore, 0) / results.length,
        );

  return {
    newDocumentsPerWeek: [],
    newDossiersPerWeek,
    byInstitution: [],
    bySource: [...bySource.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    byDocumentType: [],
    byLegislativeStage: [...byStage.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    byPolicyArea: [...byPolicyArea.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    openConsultationDeadlines,
    scheduledVotes,
    averageContextScore,
    newDocumentsPerMonitor: monitors.map((m) => ({
      name: m.name,
      count: m.newMatchCount,
    })),
    mostActiveDossiers,
    trendPercent: 0,
  };
}
