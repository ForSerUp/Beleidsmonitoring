"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";

type CoverageRow = {
  sourceId: string;
  oldestSourceDate: string | null;
  newestSourceDate: string | null;
  canonicalDocuments: number | null;
};

export function SearchScopeBanner() {
  const [scope, setScope] = useState<string | null>(null);
  const [archiveMode, setArchiveMode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [statusRes, searchRes] = await Promise.all([
          fetch("/api/archive/status"),
          fetch("/api/search?q=test&limit=1"),
        ]);
        if (cancelled) return;
        const status = (await statusRes.json()) as {
          coverage?: CoverageRow[];
        };
        const search = (await searchRes.json()) as { mode?: string; note?: string };

        const tk = status.coverage?.find((c) => c.sourceId === "tweede_kamer");
        const parts: string[] = [];
        if (tk?.oldestSourceDate && tk?.newestSourceDate) {
          parts.push(
            `TK geïndexeerd ${tk.oldestSourceDate.slice(0, 10)} t/m ${tk.newestSourceDate.slice(0, 10)}`,
          );
        }
        if (tk?.canonicalDocuments) {
          parts.push(`${tk.canonicalDocuments} TK-documenten`);
        }
        setScope(parts.length > 0 ? parts.join(" · ") : null);
        setArchiveMode(
          search.mode === "fts_archive"
            ? "Zoeken in volledig archief (FTS)"
            : search.note ?? null,
        );
      } catch {
        if (!cancelled) setScope(null);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!scope && !archiveMode) return null;

  return (
    <div className="mb-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
      <div>
        {archiveMode && <p>{archiveMode}</p>}
        {scope && <p className="text-slate-500">{scope}</p>}
      </div>
    </div>
  );
}
