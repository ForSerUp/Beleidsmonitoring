import { NextResponse } from "next/server";
import { z } from "zod";
import { enrichDossierFromSources } from "@/lib/eu/dossier-enrich";
import { persistEuCatalogToSupabase } from "@/lib/supabase/sync-documents";
import { hasSupabaseConfig, usesLocalCatalog } from "@/lib/supabase/config";
import type { Document, LegislativeDossier } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;

const enrichSchema = z.object({
  dossierId: z.string().min(1),
  celexNumber: z.string().nullable().optional(),
  comNumber: z.string().nullable().optional(),
  procedureId: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  titleEn: z.string().nullable().optional(),
  committee: z.string().nullable().optional(),
  seedEpIdentifiers: z.array(z.string()).optional(),
  extraCelex: z.array(z.string()).optional(),
  existingDocuments: z.array(z.custom<Document>()).optional(),
  existingDossiers: z.array(z.custom<LegislativeDossier>()).optional(),
  persist: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const parsed = enrichSchema.parse(body);

    const result = await enrichDossierFromSources(
      {
        dossierId: parsed.dossierId,
        celexNumber: parsed.celexNumber,
        comNumber: parsed.comNumber,
        procedureId: parsed.procedureId,
        title: parsed.title,
        titleEn: parsed.titleEn,
        committee: parsed.committee,
        seedEpIdentifiers: parsed.seedEpIdentifiers,
        extraCelex: parsed.extraCelex,
      },
      parsed.existingDocuments ?? [],
      parsed.existingDossiers ?? [],
    );

    let persistWarning: string | null = null;
    if (parsed.persist && hasSupabaseConfig() && !usesLocalCatalog()) {
      const docs = result.documents;
      const dossiers = result.dossier ? [result.dossier] : [];
      if (docs.length > 0 || dossiers.length > 0) {
        const persistResult = await persistEuCatalogToSupabase(docs, dossiers);
        if (!persistResult.ok) {
          persistWarning = persistResult.error ?? "Supabase-opslag mislukt";
        }
      }
    }

    return NextResponse.json({
      ok: true,
      documents: result.documents,
      dossier: result.dossier,
      fetched: result.fetched,
      linked: result.linked,
      sources: result.sources,
      attempts: result.attempts,
      linkedFromCatalog: result.linkedFromCatalog,
      persistWarning,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Dossierverrijking mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
