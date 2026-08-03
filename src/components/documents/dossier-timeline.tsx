"use client";

import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { ExternalLink } from "lucide-react";
import { institutionDisplayLabel } from "@/lib/eu/timeline";
import type { DossierTimelineEvent } from "@/lib/types";

export function DossierTimeline({
  events,
  highlightDocumentId,
  emptyMessage = "Nog geen processtappen gevonden voor dit document. Na synchronisatie verschijnen hier gekoppelde stukken uit dezelfde procedure.",
}: {
  events: DossierTimelineEvent[];
  highlightDocumentId?: string;
  emptyMessage?: string;
}) {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));

  if (sorted.length === 0) {
    return <p className="text-sm text-slate-500">{emptyMessage}</p>;
  }

  return (
    <ol className="relative space-y-5 border-l border-slate-200 pl-5">
      {sorted.map((event) => {
        const isCurrent = event.documentId === highlightDocumentId;
        return (
          <li key={event.id} className="relative">
            <span
              className={`absolute -left-[1.61rem] top-1 h-2.5 w-2.5 rounded-full border-2 border-white ${
                isCurrent ? "bg-amber-500 ring-2 ring-amber-200" : "bg-indigo-600"
              }`}
            />
            <p className="text-xs font-medium uppercase tracking-wide text-indigo-700">
              {format(parseISO(event.date), "d MMMM yyyy", { locale: nl })}
              {isCurrent && (
                <span className="ml-2 normal-case text-amber-700">· dit document</span>
              )}
            </p>
            <p className="mt-0.5 text-sm font-medium text-slate-900">{event.description}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {event.institution && (
                <span>{institutionDisplayLabel(event.institution) ?? event.institution}</span>
              )}
              {event.institution && <span className="mx-1.5">·</span>}
              <a
                href={event.officialSourceUrl ?? event.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline"
              >
                Officiële bron
                <ExternalLink className="h-3 w-3" />
              </a>
              {event.documentId && event.documentId !== highlightDocumentId && (
                <>
                  <span className="mx-1.5">·</span>
                  <Link
                    href={`/documents/${event.documentId}?from=eu-search`}
                    className="text-indigo-700 hover:underline"
                  >
                    Document
                  </Link>
                </>
              )}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
