"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  ArrowLeft,
  ExternalLink,
  FileQuestion,
  ListPlus,
  Share2,
} from "lucide-react";
import { toast } from "sonner";
import {
  addDocumentToList,
  getDocument,
  listListDocuments,
  listLists,
  removeDocumentFromList,
} from "@/lib/data/repository";
import { resolveVotingForDocument } from "@/lib/sources/tweede-kamer-votes";
import { getDocumentArea, EU_DOCUMENT_TYPE_LABELS, EU_STATUS_LABELS, LEGISLATIVE_STAGE_LABELS } from "@/lib/eu/constants";
import { euDocumentDisplayTitle } from "@/lib/eu/document-context";
import { EuDocumentProcessPanel } from "@/components/documents/eu-document-process-panel";
import type { Document, VotingResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DocumentReader } from "@/components/documents/document-reader";
import {
  VotingPanel,
  VotingPanelSkeleton,
} from "@/components/documents/voting-panel";
import { DocumentMetaSidebar } from "@/components/documents/document-meta-sidebar";
import { setStoredMonitoringArea } from "@/lib/eu/use-monitoring-area";

function isMotie(document: Document): boolean {
  if (document.documentType === "Motie") return true;
  const soort = document.metadata.soort;
  return typeof soort === "string" && soort.toLowerCase().includes("motie");
}

function needsFreshTweedeKamerResolve(document: Document): boolean {
  if (document.source !== "tweede_kamer") return false;
  const contentType = document.metadata.contentType;
  return typeof contentType !== "string" || contentType.length === 0;
}

async function resolveDocument(id: string): Promise<Document | null> {
  const local = getDocument(id);
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id,
  );

  if (uuidLike) {
    try {
      const response = await fetch(
        `/api/documents/resolve?id=${encodeURIComponent(id)}`,
      );
      const data = (await response.json()) as {
        ok: boolean;
        document?: Document | null;
      };
      return data.ok ? (data.document ?? null) : local ?? null;
    } catch {
      return local ?? null;
    }
  }

  if (id.startsWith("tk-")) {
    const externalId = id.slice("tk-".length);
    try {
      // Server-side resolve levert actuele ContentType + tekstextractie op.
      const response = await fetch(
        `/api/documents/resolve?externalId=${encodeURIComponent(externalId)}`,
      );
      const data = (await response.json()) as {
        ok: boolean;
        document?: Document | null;
      };
      if (data.ok && data.document) return data.document;
    } catch {
      /* fall through */
    }
    return local ?? null;
  }

  if (local && !needsFreshTweedeKamerResolve(local)) return local;
  return local ?? null;
}

function DetailSkeleton() {
  return (
    <div className="mx-auto grid w-full max-w-7xl flex-1 gap-5 p-4 lg:grid-cols-[1fr_320px] lg:p-6">
      <div className="space-y-4">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  );
}

function ListQuickToggle({ document }: { document: Document }) {
  const [version, setVersion] = useState(0);
  const lists = useMemo(() => {
    void version;
    return listLists();
  }, [version]);
  const memberships = useMemo(() => {
    void version;
    return new Set(
      listListDocuments()
        .filter((entry) => entry.documentId === document.id)
        .map((entry) => entry.listId),
    );
  }, [document.id, version]);

  if (lists.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mijn lijsten</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {lists.map((list) => {
          const active = memberships.has(list.id);
          return (
            <button
              key={list.id}
              type="button"
              onClick={() => {
                if (active) {
                  removeDocumentFromList(list.id, document.id);
                  toast.success(`Verwijderd uit '${list.name}'`);
                } else {
                  addDocumentToList(list.id, document.id);
                  toast.success(`Toegevoegd aan '${list.name}'`);
                }
                setVersion((v) => v + 1);
              }}
              className={cn(
                "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                active
                  ? "border-blue-300 bg-blue-50 text-blue-800"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50",
              )}
            >
              <span className="truncate">{list.name}</span>
              <span className="shrink-0 text-[11px]">
                {active ? "Toegevoegd" : "Toevoegen"}
              </span>
            </button>
          );
        })}
        <Link
          href="/lists"
          className="mt-1 block text-center text-xs text-blue-700 hover:underline"
        >
          Alle lijsten beheren
        </Link>
      </CardContent>
    </Card>
  );
}

export function DocumentDetailView({
  id,
  query,
  from,
}: {
  id: string;
  query?: string;
  from?: string;
}) {
  const [document, setDocument] = useState<Document | null | undefined>(
    undefined,
  );
  const [voting, setVoting] = useState<VotingResult | null>(null);
  const [votingLoading, setVotingLoading] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [selectedListId, setSelectedListId] = useState("");
  const [listVersion, setListVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setDocument(undefined);
    resolveDocument(id).then((doc) => {
      if (!cancelled) setDocument(doc);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!document) return;
    if (from === "eu-search" || getDocumentArea(document) === "EU") {
      setStoredMonitoringArea("EU");
    }
  }, [document, from]);

  useEffect(() => {
    if (!document || !isMotie(document)) {
      setVoting(null);
      return;
    }
    let cancelled = false;
    setVotingLoading(true);
    resolveVotingForDocument(document).then((result) => {
      if (!cancelled) {
        setVoting(result);
        setVotingLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [document]);

  const lists = useMemo(() => {
    void listVersion;
    return listLists();
  }, [listVersion]);

  const backHref = from === "eu-search" ? "/monitoring/eu" : "/";
  const backLabel =
    from === "eu-search" ? "Terug naar EU-zoeken" : "Terug naar zoekresultaten";

  if (document === undefined) {
    return <DetailSkeleton />;
  }

  if (document === null) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <FileQuestion className="h-10 w-10 text-slate-400" />
        <h1 className="text-lg font-semibold text-slate-900">
          Document niet gevonden
        </h1>
        <p className="text-sm text-slate-500">
          Dit document kon niet worden geladen. Mogelijk is het verwijderd of
          is de link niet meer geldig.
        </p>
        <Button asChild variant="outline">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        </Button>
      </div>
    );
  }

  const isEu = getDocumentArea(document) === "EU";
  const displayTitle = isEu ? euDocumentDisplayTitle(document) : document.title;
  const stageLabel =
    isEu && document.legislativeStage
      ? LEGISLATIVE_STAGE_LABELS[document.legislativeStage]
      : null;
  const statusLabel =
    isEu && document.euStatus ? EU_STATUS_LABELS[document.euStatus] : null;
  const typeLabel =
    isEu && typeof document.documentType === "string"
      ? EU_DOCUMENT_TYPE_LABELS[document.documentType as keyof typeof EU_DOCUMENT_TYPE_LABELS] ??
        document.documentType
      : document.documentType;

  function handleShare() {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/documents/${id}`
        : `/documents/${id}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(
        () => toast.success("Link naar document gekopieerd"),
        () => toast.error("Kopiëren van link mislukt"),
      );
    } else {
      toast.error("Kopiëren wordt niet ondersteund in deze browser");
    }
  }

  function handleAddToList() {
    if (!selectedListId) {
      toast.error("Kies eerst een lijst");
      return;
    }
    const entry = addDocumentToList(selectedListId, document!.id);
    if (entry) {
      toast.success("Document toegevoegd aan lijst");
      setListOpen(false);
      setSelectedListId("");
      setListVersion((v) => v + 1);
    } else {
      toast.error("Toevoegen aan lijst mislukt");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <Link
        href={backHref}
        className="inline-flex w-fit items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {backLabel}
      </Link>

      <div className="grid gap-5 lg:grid-cols-[200px_1fr_300px] xl:grid-cols-[220px_1fr_320px]">
        <aside className="hidden flex-col gap-4 lg:flex">
          <ListQuickToggle document={document} />
        </aside>

        <main className="min-w-0 space-y-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge>{typeLabel}</Badge>
              {stageLabel && (
                <Badge className="border-0 bg-indigo-100 text-indigo-800">{stageLabel}</Badge>
              )}
              {statusLabel && (
                <Badge variant="secondary" className="border-0 bg-blue-50 text-blue-800">
                  {statusLabel}
                </Badge>
              )}
              {document.metadata.isDemoSeed && (
                <Badge variant="warning">Demo-document</Badge>
              )}
              <span>{document.organisation}</span>
              <span className="text-slate-300">·</span>
              <span>
                {format(parseISO(document.publishedAt), "d MMMM yyyy", {
                  locale: nl,
                })}
              </span>
            </div>
            <h1 className="text-xl font-semibold leading-snug text-slate-900 lg:text-2xl">
              {displayTitle}
            </h1>
            {isEu && document.titleEn && document.titleEn !== displayTitle && (
              <p className="text-sm text-slate-500">EN: {document.titleEn}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => setListOpen(true)}>
                <ListPlus className="h-3.5 w-3.5" />
                + Lijst
              </Button>
              {!isEu && (
                <Button size="sm" variant="outline" onClick={handleShare}>
                  <Share2 className="h-3.5 w-3.5" />
                  Delen
                </Button>
              )}
              <Button asChild size="sm" variant="outline">
                <a
                  href={document.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Bron openen
                </a>
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="pt-4">
              <DocumentReader
                document={document}
                query={query}
                preferPdf={false}
                onDocumentUpdated={setDocument}
              />
            </CardContent>
          </Card>

          {isEu && <EuDocumentProcessPanel document={document} />}

          {isMotie(document) &&
            (votingLoading || !voting ? (
              <VotingPanelSkeleton />
            ) : (
              <VotingPanel voting={voting} />
            ))}

          <div className="lg:hidden">
            <ListQuickToggle document={document} />
          </div>
        </main>

        <aside className="min-w-0">
          <DocumentMetaSidebar document={document} />
        </aside>
      </div>

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Toevoegen aan lijst</DialogTitle>
          </DialogHeader>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {lists.length === 0 && (
              <p className="text-sm text-slate-500">
                Nog geen lijsten aangemaakt. Ga naar Lijsten om er een aan te
                maken.
              </p>
            )}
            {lists.map((list) => (
              <button
                key={list.id}
                type="button"
                onClick={() => setSelectedListId(list.id)}
                className={cn(
                  "flex w-full flex-col rounded-xl border px-3 py-2 text-left text-sm",
                  selectedListId === list.id
                    ? "border-blue-600 bg-blue-50"
                    : "border-slate-200 hover:bg-slate-50",
                )}
              >
                <span className="font-medium text-slate-900">{list.name}</span>
                <span className="text-xs text-slate-500">
                  {list.documentCount} documenten
                </span>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setListOpen(false)}
            >
              Annuleren
            </Button>
            <Button type="button" onClick={handleAddToList}>
              Toevoegen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
