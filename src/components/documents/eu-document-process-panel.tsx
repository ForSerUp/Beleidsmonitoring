"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Building2, FileStack, Hash, User, Users } from "lucide-react";
import {
  EP_COMMITTEE_NAMES,
  EU_STATUS_LABELS,
  LEGISLATIVE_STAGE_LABELS,
  PROCEDURE_TYPE_LABELS,
} from "@/lib/eu/constants";
import {
  euDocumentDisplayTitle,
  resolveEuDocumentContext,
} from "@/lib/eu/document-context";
import type { Document } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DossierTimeline } from "@/components/documents/dossier-timeline";

function ActorRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | null | undefined;
}) {
  if (!value?.trim()) return null;
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">{label}</p>
        <p className="text-sm text-slate-800">{value}</p>
      </div>
    </div>
  );
}

export function EuDocumentProcessPanel({ document }: { document: Document }) {
  const context = useMemo(() => resolveEuDocumentContext(document), [document]);
  const { dossier, timelineEvents, currentStage, hasIdentifiers, actors } = context;

  const stageLabel = currentStage ? LEGISLATIVE_STAGE_LABELS[currentStage] : null;
  const statusLabel = document.euStatus ? EU_STATUS_LABELS[document.euStatus] : null;
  const procedureLabel =
    document.procedureType && PROCEDURE_TYPE_LABELS[document.procedureType]
      ? PROCEDURE_TYPE_LABELS[document.procedureType]
      : null;

  const committeeDisplay =
    actors.committee && EP_COMMITTEE_NAMES[actors.committee as keyof typeof EP_COMMITTEE_NAMES]
      ? `${actors.committee} — ${EP_COMMITTEE_NAMES[actors.committee as keyof typeof EP_COMMITTEE_NAMES]}`
      : actors.committee;

  const dossierTitle = dossier
    ? dossier.titleNl ?? dossier.titleEn ?? dossier.title
    : euDocumentDisplayTitle(document);

  const timelineEmptyMessage = hasIdentifiers
    ? "Geen andere stappen gevonden voor deze procedure. Synchroniseer opnieuw om gekoppelde documenten op te halen."
    : "Geen procedure-ID of CELEX/COM bekend — tijdlijn kan pas worden opgebouwd na verrijking via sync.";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Proces &amp; status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {stageLabel && (
              <Badge className="border-0 bg-indigo-100 text-indigo-800">{stageLabel}</Badge>
            )}
            {statusLabel && (
              <Badge variant="secondary" className="border-0 bg-blue-50 text-blue-800">
                {statusLabel}
              </Badge>
            )}
            {procedureLabel && (
              <Badge variant="secondary" className="border-0 bg-slate-100 text-slate-700">
                {procedureLabel}
              </Badge>
            )}
          </div>

          {dossier ? (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-indigo-600">
                Gerelateerd dossier
              </p>
              <p className="mt-0.5 text-sm font-medium text-slate-900">{dossierTitle}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {dossier.procedureId && dossier.procedureId !== "onbekend" && (
                  <span className="font-mono text-[11px] text-slate-500">{dossier.procedureId}</span>
                )}
                {dossier.comNumber && (
                  <span className="font-mono text-[11px] text-slate-500">{dossier.comNumber}</span>
                )}
                <Button type="button" size="sm" variant="outline" className="h-7" asChild>
                  <Link href={`/monitoring/eu/dossiers/${dossier.id}`}>
                    <FileStack className="h-3 w-3" />
                    Bekijk volledig dossier
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              {hasIdentifiers ? (
                <>
                  Nog geen dossier gekoppeld, maar identifiers zijn bekend
                  {[document.procedureId, document.comNumber, document.celexNumber]
                    .filter(Boolean)
                    .map((id) => (
                      <span key={id} className="ml-1 font-mono text-xs text-slate-500">
                        {id}
                      </span>
                    ))}
                  . Synchroniseer opnieuw om koppeling en tijdlijn te verrijken.
                </>
              ) : (
                <>
                  Geen dossier of procedure-identifiers bekend. Open het officiële document
                  bij de bron voor meer context.
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Betrokkenen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {actors.institutions.length > 0 && (
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 shrink-0 text-slate-400">
                <Users className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">
                  Instellingen
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {actors.institutions.map((inst) => (
                    <Badge
                      key={inst}
                      variant="secondary"
                      className="border-0 bg-slate-100 font-normal text-slate-700"
                    >
                      {inst}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          )}
          <ActorRow icon={<Building2 className="h-4 w-4" />} label="EP-commissie" value={committeeDisplay} />
          <ActorRow icon={<User className="h-4 w-4" />} label="Rapporteur" value={actors.rapporteur} />
          {actors.rapporteurGroup && (
            <ActorRow icon={<Hash className="h-4 w-4" />} label="Fractie rapporteur" value={actors.rapporteurGroup} />
          )}
          <ActorRow icon={<Building2 className="h-4 w-4" />} label="Lead DG (Commissie)" value={actors.leadDg} />
          {!actors.institutions.length &&
            !committeeDisplay &&
            !actors.rapporteur &&
            !actors.leadDg && (
              <p className="text-sm text-slate-500">
                Nog geen betrokkenen bekend voor dit document.
              </p>
            )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Tijdlijn</CardTitle>
        </CardHeader>
        <CardContent>
          <DossierTimeline
            events={timelineEvents}
            highlightDocumentId={document.id}
            emptyMessage={timelineEmptyMessage}
          />
        </CardContent>
      </Card>
    </div>
  );
}
