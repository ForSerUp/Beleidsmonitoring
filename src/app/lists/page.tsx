"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe2,
  Landmark,
  Plus,
  Share2,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createList,
  createListShare,
  getDocument,
  getListSharesForList,
  listListDocuments,
  listLists,
  removeDocumentFromList,
  updateListNote,
} from "@/lib/data/repository";
import { getDocumentArea } from "@/lib/eu/constants";
import { notifyByEmail } from "@/lib/notifications/client";
import type { MonitoringArea } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

export default function ListsPage() {
  const [version, setVersion] = useState(0);
  const lists = useMemo(() => {
    void version;
    return listLists();
  }, [version]);
  const [selectedListId, setSelectedListId] = useState(lists[0]?.id ?? "");
  const [createOpen, setCreateOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [shareEmail, setShareEmail] = useState("");
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [areaFilter, setAreaFilter] = useState<"all" | MonitoringArea>("all");

  function shareUrlFor(token: string): string {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/lists/shared/${token}`;
  }

  const selectedList = lists.find((list) => list.id === selectedListId) ?? lists[0];
  const allItems = selectedList
    ? listListDocuments(selectedList.id).map((item) => ({
        ...item,
        document: getDocument(item.documentId),
      }))
    : [];
  const items = allItems.filter((item) => {
    if (areaFilter === "all") return true;
    if (!item.document) return true;
    return getDocumentArea(item.document) === areaFilter;
  });
  const areaCounts = {
    NL: allItems.filter((item) => !item.document || getDocumentArea(item.document) === "NL").length,
    EU: allItems.filter((item) => item.document && getDocumentArea(item.document) === "EU").length,
  };
  const existingShares = useMemo(() => {
    void version;
    return selectedList ? getListSharesForList(selectedList.id) : [];
  }, [selectedList, version]);

  function refresh() {
    setVersion((value) => value + 1);
  }

  function handleCreate() {
    if (!name.trim()) {
      toast.error("Geef de lijst een naam.");
      return;
    }
    const list = createList(name.trim(), description.trim() || null);
    setCreateOpen(false);
    setName("");
    setDescription("");
    setSelectedListId(list.id);
    refresh();
    toast.success("Lijst aangemaakt.");
  }

  function handleExport() {
    if (!selectedList) return;
    const payload = {
      list: selectedList,
      documents: items.map((item) => ({
        title: item.document?.title,
        sourceUrl: item.document?.sourceUrl,
        note: item.note,
        addedAt: item.createdAt,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${selectedList.name.toLowerCase().replace(/\s+/g, "-")}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Lijst geëxporteerd.");
  }

  function openShare() {
    setShareLink(null);
    setShareCopied(false);
    setShareEmail("");
    setShareOpen(true);
  }

  function handleCreateShareLink() {
    if (!selectedList) return;
    const share = createListShare(selectedList.id);
    if (!share) {
      toast.error("Kon geen deellink aanmaken.");
      return;
    }
    setShareLink(shareUrlFor(share.token));
    setShareCopied(false);
    refresh();
    toast.success("Deellink aangemaakt (alleen-lezen).");
  }

  async function handleCopyShareLink() {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setShareCopied(true);
      toast.success("Link gekopieerd naar klembord.");
    } catch {
      toast.error("Kopiëren mislukt. Selecteer en kopieer de link handmatig.");
    }
  }

  async function handleSendInvite() {
    if (!selectedList) return;
    if (!shareEmail.includes("@")) {
      toast.error("Voer een geldig e-mailadres in.");
      return;
    }
    const link = shareLink ?? shareUrlFor(createListShare(selectedList.id)?.token ?? "");
    if (!shareLink) {
      setShareLink(link);
      refresh();
    }
    setSendingInvite(true);
    try {
      const result = await notifyByEmail({
        to: shareEmail,
        subject: `Gedeelde lijst: ${selectedList.name}`,
        message: `${selectedList.name} is met u gedeeld via Beleidsmonitor.\n\nBekijk de lijst (alleen-lezen): ${link}`,
      });
      if (result.simulated) {
        toast.message(`E-mail gesimuleerd naar ${shareEmail} (geen RESEND_API_KEY/SMTP ingesteld).`);
      } else if (result.sent) {
        toast.success(`Uitnodiging verzonden naar ${shareEmail}.`);
      } else {
        toast.error(result.error ?? "Verzenden van uitnodiging mislukt.");
      }
    } finally {
      setSendingInvite(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Lijsten</h1>
          <p className="text-sm text-slate-500">
            Bewaar documenten, voeg notities toe en deel met collega’s.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openShare} disabled={!selectedList}>
            <Share2 className="h-4 w-4" />
            Delen
          </Button>
          <Button variant="outline" onClick={handleExport} disabled={!selectedList}>
            <Download className="h-4 w-4" />
            Exporteren
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Nieuwe lijst
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Mijn lijsten</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {lists.map((list) => (
              <button
                key={list.id}
                type="button"
                onClick={() => setSelectedListId(list.id)}
                className={`w-full rounded-xl border px-3 py-2 text-left transition-colors ${
                  selectedList?.id === list.id
                    ? "border-blue-300 bg-blue-50"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="text-sm font-medium">{list.name}</div>
                <div className="text-xs text-slate-500">
                  {list.documentCount} documenten
                </div>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{selectedList?.name ?? "Geen lijst geselecteerd"}</CardTitle>
            {selectedList?.description && (
              <p className="text-sm text-slate-500">{selectedList.description}</p>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `Alle documenten (${allItems.length})`],
                  ["NL", `Nederland (${areaCounts.NL})`],
                  ["EU", `Europese Unie (${areaCounts.EU})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAreaFilter(id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    areaFilter === id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {items.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                Deze lijst is nog leeg. Voeg documenten toe via de knop “+ Lijst” in zoekresultaten.
              </div>
            )}
            {items.map((item) => {
              const itemArea = item.document ? getDocumentArea(item.document) : "NL";
              return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5">
                      <Badge
                        className={`shrink-0 gap-1 border-0 px-1.5 py-0 text-[10px] font-semibold text-white ${
                          itemArea === "EU" ? "bg-indigo-600" : "bg-blue-700"
                        }`}
                      >
                        {itemArea === "EU" ? (
                          <Globe2 className="h-2.5 w-2.5" />
                        ) : (
                          <Landmark className="h-2.5 w-2.5" />
                        )}
                        {itemArea}
                      </Badge>
                      <Link
                        href={`/documents/${item.documentId}`}
                        className="text-sm font-semibold text-blue-800 hover:underline"
                      >
                        {item.document?.title ?? "Onbekend document"}
                      </Link>
                      {item.document?.sourceUrl && (
                        <a
                          href={item.document.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Bron openen"
                          className="mt-0.5 shrink-0 text-slate-400 hover:text-slate-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-500">
                      {item.document && (
                        <>
                          <Badge variant="secondary">{item.document.documentType}</Badge>
                          <span>{item.document.organisation}</span>
                          <span>
                            {format(parseISO(item.document.publishedAt), "d MMM yyyy", {
                              locale: nl,
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Verwijderen uit lijst"
                    onClick={() => {
                      removeDocumentFromList(item.listId, item.documentId);
                      refresh();
                      toast.success("Document verwijderd uit lijst.");
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-slate-500" />
                  </Button>
                </div>
                <div className="mt-3 space-y-2">
                  <Label className="flex items-center gap-1.5 text-xs">
                    <StickyNote className="h-3.5 w-3.5" />
                    Notitie
                  </Label>
                  <Textarea
                    value={noteDrafts[item.id] ?? item.note ?? ""}
                    onChange={(event) =>
                      setNoteDrafts((prev) => ({
                        ...prev,
                        [item.id]: event.target.value,
                      }))
                    }
                    rows={2}
                    placeholder="Voeg een notitie toe…"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      updateListNote(
                        item.listId,
                        item.documentId,
                        (noteDrafts[item.id] ?? item.note ?? "").trim() || null,
                      );
                      refresh();
                      toast.success("Notitie opgeslagen.");
                    }}
                  >
                    Notitie opslaan
                  </Button>
                </div>
              </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nieuwe lijst</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="list-name">Naam</Label>
              <Input
                id="list-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="list-description">Beschrijving</Label>
              <Textarea
                id="list-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Annuleren
            </Button>
            <Button onClick={handleCreate}>Opslaan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lijst delen</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Demo-omgeving: de deellink werkt zolang u in dezelfde browser
              blijft (geen serveropslag). Teamleden met toegang tot dezelfde
              sessie zien de lijst alleen-lezen.
            </div>

            <div className="space-y-1.5">
              <Label>Alleen-lezen deellink</Label>
              {shareLink ? (
                <div className="flex gap-2">
                  <Input readOnly value={shareLink} className="text-xs" />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Link kopiëren"
                    onClick={() => void handleCopyShareLink()}
                  >
                    {shareCopied ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleCreateShareLink}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Deellink aanmaken
                </Button>
              )}
              {existingShares.length > 0 && (
                <p className="text-xs text-slate-500">
                  {existingShares.length} actieve deellink(en) voor deze lijst.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-email">E-mailadres teamlid (optioneel)</Label>
              <Input
                id="share-email"
                type="email"
                value={shareEmail}
                onChange={(event) => setShareEmail(event.target.value)}
                placeholder="collega@organisatie.nl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareOpen(false)}>
              Sluiten
            </Button>
            <Button
              onClick={() => void handleSendInvite()}
              disabled={sendingInvite || !shareEmail}
            >
              Uitnodigen per e-mail
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
