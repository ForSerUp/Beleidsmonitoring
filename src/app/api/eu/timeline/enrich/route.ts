import { NextResponse } from "next/server";
import { z } from "zod";
import { enrichDossierTimeline } from "@/lib/eu/timeline-ai";

export const runtime = "nodejs";

const enrichSchema = z.object({
  dossierId: z.string().min(1),
  dossierTitle: z.string().optional(),
  documents: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      titleNl: z.string().nullable().optional(),
      titleEn: z.string().nullable().optional(),
      documentType: z.string().min(1),
      publishedAt: z.string().min(1),
      sourceUrl: z.string().url(),
      organisation: z.string().nullable().optional(),
      legislativeStage: z.string().nullable().optional(),
      celexNumber: z.string().nullable().optional(),
      procedureId: z.string().nullable().optional(),
    }),
  ),
});

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const parsed = enrichSchema.parse(body);

    const result = await enrichDossierTimeline(parsed);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Tijdlijn verrijking mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
