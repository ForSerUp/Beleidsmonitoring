"use client";

import { useMemo } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { Building2, Calendar, FileStack, Globe2, Hash, User } from "lucide-react";
import { getAllDocuments } from "@/lib/data/repository";
import { EU_STATUS_LABELS, getDocumentArea } from "@/lib/eu/constants";
import { getEuDocuments } from "@/lib/eu/store";
import type { Document } from "@/lib/types";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

function MetaRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">
          {label}
        </p>
        <p className="truncate text-sm text-slate-800" title={typeof value === "string" ? value : undefined}>
          {value}
        </p>
      </div>
    </div>
  );
}

function findRelatedDocuments(document: Document, limit = 5): Document[] {
  const all =
    getDocumentArea(document) === "EU" ? getEuDocuments() : getAllDocuments();
  const scored = all
    .filter((candidate) => candidate.id !== document.id)
    .map((candidate) => {
      const sharedTopics = candidate.topics.filter((topic) =>
        document.topics.includes(topic),
      ).length;
      const sameOrg = candidate.organisation === document.organisation ? 1 : 0;
      return { candidate, weight: sharedTopics * 2 + sameOrg };
    })
    .filter((entry) => entry.weight > 0)
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        b.candidate.publishedAt.localeCompare(a.candidate.publishedAt),
    );
  return scored.slice(0, limit).map((entry) => entry.candidate);
}

export function DocumentMetaSidebar({ document }: { document: Document }) {
  const related = useMemo(() => findRelatedDocuments(document), [document]);
  const nummer = document.metadata.nummer as string | null | undefined;
  const dossier = document.metadata.dossier as string | null | undefined;
  const vergaderjaar = document.metadata.vergaderjaar as string | null | undefined;
  const isEu = getDocumentArea(document) === "EU";

  return (
    <div className="space-y-4">
      {isEu && (
        <Badge className="w-fit gap-1 border-0 bg-indigo-600 text-white">
          <Globe2 className="h-3 w-3" />
          Europese Unie
        </Badge>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Documentgegevens</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3.5">
          <MetaRow
            icon={<Building2 className="h-4 w-4" />}
            label={isEu ? "Europese instelling" : "Organisatie"}
            value={document.organisation}
          />
          <MetaRow
            icon={<Calendar className="h-4 w-4" />}
            label="Gepubliceerd"
            value={format(parseISO(document.publishedAt), "d MMMM yyyy", {
              locale: nl,
            })}
          />
          {isEu && document.euStatus && (
            <MetaRow
              icon={<Hash className="h-4 w-4" />}
              label="Status"
              value={EU_STATUS_LABELS[document.euStatus]}
            />
          )}
          {isEu && document.procedureId && (
            <MetaRow
              icon={<Hash className="h-4 w-4" />}
              label="Procedure-ID"
              value={document.procedureId}
            />
          )}
          {isEu && document.comNumber && (
            <MetaRow icon={<Hash className="h-4 w-4" />} label="COM-nummer" value={document.comNumber} />
          )}
          {isEu && document.celexNumber && (
            <MetaRow icon={<Hash className="h-4 w-4" />} label="CELEX-nummer" value={document.celexNumber} />
          )}
          {isEu && document.dossierId && (
            <MetaRow
              icon={<FileStack className="h-4 w-4" />}
              label="Dossier"
              value={
                <Link
                  href={`/monitoring/eu/dossiers/${document.dossierId}`}
                  className="text-indigo-700 hover:underline"
                >
                  Dossier bekijken
                </Link>
              }
            />
          )}
          {!isEu && (nummer || dossier) && (
            <MetaRow
              icon={<Hash className="h-4 w-4" />}
              label={dossier ? "Dossier / kenmerk" : "Kenmerk"}
              value={[nummer, dossier].filter(Boolean).join(" · ")}
            />
          )}
          {!isEu && vergaderjaar && (
            <MetaRow
              icon={<Hash className="h-4 w-4" />}
              label="Vergaderjaar"
              value={vergaderjaar}
            />
          )}
          {isEu && document.rapporteur && (
            <MetaRow icon={<User className="h-4 w-4" />} label="Rapporteur" value={document.rapporteur} />
          )}
          {!isEu && (document.politician || document.author) && (
            <MetaRow
              icon={<User className="h-4 w-4" />}
              label="Indiener / auteur"
              value={document.politician || document.author}
            />
          )}

          {document.topics.length > 0 && (
            <>
              <Separator />
              <div>
                <p className="mb-1.5 text-[11px] uppercase tracking-wide text-slate-400">
                  Onderwerpen
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {document.topics.map((topic) => (
                    <Badge
                      key={topic}
                      variant="secondary"
                      className="border-0 bg-slate-100 font-normal capitalize text-slate-600"
                    >
                      {topic}
                    </Badge>
                  ))}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {related.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Gerelateerde documenten</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {related.map((doc) => (
              <Link
                key={doc.id}
                href={`/documents/${doc.id}`}
                className="block rounded-lg px-2 py-2 text-sm transition-colors hover:bg-slate-50"
              >
                <p className="line-clamp-2 font-medium text-slate-800">
                  {doc.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {doc.documentType}
                  <span className="mx-1 text-slate-300">·</span>
                  {format(parseISO(doc.publishedAt), "d MMM yyyy", {
                    locale: nl,
                  })}
                </p>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
