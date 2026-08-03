"use client";

import { use, useMemo } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { ExternalLink, Lock } from "lucide-react";
import {
  getDocument,
  getListById,
  getListShareByToken,
  listListDocuments,
} from "@/lib/data/repository";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function SharedListPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const share = useMemo(() => getListShareByToken(token), [token]);
  const list = useMemo(
    () => (share ? getListById(share.listId) : undefined),
    [share],
  );
  const items = useMemo(() => {
    if (!list) return [];
    return listListDocuments(list.id).map((item) => ({
      ...item,
      document: getDocument(item.documentId),
    }));
  }, [list]);

  if (!share || !list) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Lock className="h-8 w-8 text-slate-400" />
        <h1 className="text-lg font-semibold text-slate-900">
          Deellink niet gevonden
        </h1>
        <p className="text-sm text-slate-500">
          Deze link is in deze browsersessie niet bekend. Dit is een
          demonstratie-omgeving: deellinks worden alleen in het geheugen van
          de browser bewaard waarin ze zijn aangemaakt, niet op een server.
          Vraag de afzender om de lijst opnieuw te delen in uw sessie, of
          maak zelf een nieuwe deellink aan via “Lijsten”.
        </p>
        <Link
          href="/lists"
          className="text-sm font-medium text-blue-700 hover:underline"
        >
          Naar Lijsten
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="gap-1">
          <Lock className="h-3 w-3" />
          Alleen-lezen — gedeelde lijst
        </Badge>
      </div>

      <div>
        <h1 className="text-xl font-semibold text-slate-900">{list.name}</h1>
        {list.description && (
          <p className="text-sm text-slate-500">{list.description}</p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{items.length} document(en)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              Deze lijst is nog leeg.
            </div>
          )}
          {items.map((item) => (
            <div key={item.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start gap-1.5">
                <span className="text-sm font-semibold text-slate-900">
                  {item.document?.title ?? "Onbekend document"}
                </span>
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
              {item.note && (
                <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                  {item.note}
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
