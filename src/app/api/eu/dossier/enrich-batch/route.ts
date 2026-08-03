import { NextResponse } from "next/server";
import { z } from "zod";
import { enrichDossierFromSources } from "@/lib/eu/dossier-enrich";
import { persistEuCatalogToSupabase } from "@/lib/supabase/sync-documents";
import { hasSupabaseConfig, usesLocalCatalog } from "@/lib/supabase/config";
import type { Document, LegislativeDossier } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const batchSchema = z.object({
  dossiers: z
    .array(
      z.object({
        dossierId: z.string().min(1),
        celexNumber: z.string().nullable().optional(),
        comNumber: z.string().nullable().optional(),
        procedureId: z.string().nullable().optional(),
        title: z.string().nullable().optional(),
        titleEn: z.string().nullable().optional(),
        committee: z.string().nullable().optional(),
        seedEpIdentifiers: z.array(z.string()).optional(),
      }),
    )
    .min(1)
    .max(40),
  existingDocuments: z.array(z.custom<Document>()).optional(),
  existingDossiers: z.array(z.custom<LegislativeDossier>()).optional(),
  persist: z.boolean().optional(),
  /** Delay between dossiers (ms) to avoid EP/Cellar 429s. */
  delayMs: z.number().int().min(0).max(5000).optional(),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const parsed = batchSchema.parse(body);

    const existingDocuments = [...(parsed.existingDocuments ?? [])];
    let existingDossiers = [...(parsed.existingDossiers ?? [])];
    const delayMs = parsed.delayMs ?? 800;

    const results: Array<{
      dossierId: string;
      fetched: number;
      linked: number;
      sources: string[];
      error?: string;
    }> = [];

    const allNewDocs: Document[] = [];
    const updatedDossiers: LegislativeDossier[] = [];

    for (let i = 0; i < parsed.dossiers.length; i++) {
      const item = parsed.dossiers[i]!;
      try {
        const result = await enrichDossierFromSources(
          item,
          existingDocuments,
          existingDossiers,
        );

        for (const doc of result.documents) {
          const idx = existingDocuments.findIndex((d) => d.id === doc.id);
          if (idx >= 0) existingDocuments[idx] = { ...existingDocuments[idx], ...doc };
          else existingDocuments.push(doc);
          allNewDocs.push(doc);
        }
        if (result.dossier) {
          const dIdx = existingDossiers.findIndex((d) => d.id === result.dossier!.id);
          if (dIdx >= 0) existingDossiers[dIdx] = result.dossier;
          else existingDossiers = [result.dossier, ...existingDossiers];
          updatedDossiers.push(result.dossier);
        }

        results.push({
          dossierId: item.dossierId,
          fetched: result.fetched,
          linked: result.linked,
          sources: result.sources,
        });
      } catch (error) {
        results.push({
          dossierId: item.dossierId,
          fetched: 0,
          linked: 0,
          sources: [],
          error: error instanceof Error ? error.message : "mislukt",
        });
      }

      if (i < parsed.dossiers.length - 1 && delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    let persistWarning: string | null = null;
    if (parsed.persist && hasSupabaseConfig() && !usesLocalCatalog()) {
      if (allNewDocs.length > 0 || updatedDossiers.length > 0) {
        const persistResult = await persistEuCatalogToSupabase(allNewDocs, updatedDossiers);
        if (!persistResult.ok) {
          persistWarning = persistResult.error ?? "Supabase-opslag mislukt";
        }
      }
    }

    const totalFetched = results.reduce((sum, r) => sum + r.fetched, 0);
    const totalLinked = results.reduce((sum, r) => sum + r.linked, 0);

    return NextResponse.json({
      ok: true,
      results,
      documents: allNewDocs,
      dossiers: updatedDossiers,
      totalFetched,
      totalLinked,
      persistWarning,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Batch-dossierverrijking mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
