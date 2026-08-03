import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveDocumentSummary } from "@/lib/documents/resolve-summary";
import {
  SUMMARY_GENERATED_AT_META_KEY,
  SUMMARY_SOURCE_META_KEY,
} from "@/lib/documents/summarize";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Document } from "@/lib/types";

export const runtime = "nodejs";

const metaValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const summarizeSchema = z.object({
  force: z.boolean().optional().default(false),
  document: z.object({
    id: z.string().min(1),
    externalId: z.string().min(1),
    source: z.string().min(1),
    title: z.string().min(1),
    documentType: z.string().min(1),
    publishedAt: z.string().min(1),
    modifiedAt: z.string().min(1),
    organisation: z.string().min(1),
    author: z.string().nullable().optional().default(null),
    summary: z.string().optional().default(""),
    bodyText: z.string().optional().default(""),
    sourceUrl: z.string().min(1),
    topics: z.array(z.string()).optional().default([]),
    politicalParty: z.string().nullable().optional().default(null),
    politician: z.string().nullable().optional().default(null),
    committee: z.string().nullable().optional().default(null),
    metadata: z.record(z.string(), metaValueSchema).optional().default({}),
    createdAt: z.string().optional(),
    monitoringArea: z.enum(["NL", "EU"]).optional(),
    titleNl: z.string().nullable().optional(),
    titleEn: z.string().nullable().optional(),
    procedureId: z.string().nullable().optional(),
    comNumber: z.string().nullable().optional(),
    celexNumber: z.string().nullable().optional(),
    swdNumber: z.string().nullable().optional(),
    cellarUuid: z.string().nullable().optional(),
    epDocumentNumber: z.string().nullable().optional(),
    councilDocumentNumber: z.string().nullable().optional(),
    actId: z.string().nullable().optional(),
    dossierId: z.string().nullable().optional(),
    legislativeStage: z.string().nullable().optional(),
    procedureType: z.string().nullable().optional(),
    accessStatus: z.string().nullable().optional(),
    euStatus: z.string().nullable().optional(),
    rapporteur: z.string().nullable().optional(),
    politicalGroup: z.string().nullable().optional(),
    voteType: z
      .enum(["committee", "plenary", "roll_call"])
      .nullable()
      .optional(),
    consultationDeadline: z.string().nullable().optional(),
  }),
});

async function persistSummaryBestEffort(document: Document): Promise<boolean> {
  try {
    const supabase =
      createServiceClient() ?? (await createClient().catch(() => null));
    if (!supabase) return false;

    const { data: existing, error: readError } = await supabase
      .from("bm_documents")
      .select("metadata")
      .eq("source", document.source)
      .eq("external_id", document.externalId)
      .maybeSingle();

    if (readError) {
      console.warn("[summarize] Supabase read skipped:", readError.message);
      return false;
    }
    if (!existing) return false;

    const prevMeta =
      existing.metadata &&
      typeof existing.metadata === "object" &&
      !Array.isArray(existing.metadata)
        ? (existing.metadata as Record<string, string | number | boolean | null>)
        : {};

    const { error: updateError } = await supabase
      .from("bm_documents")
      .update({
        summary: document.summary,
        metadata: {
          ...prevMeta,
          ...document.metadata,
          [SUMMARY_SOURCE_META_KEY]: document.metadata[SUMMARY_SOURCE_META_KEY],
          [SUMMARY_GENERATED_AT_META_KEY]:
            document.metadata[SUMMARY_GENERATED_AT_META_KEY],
        },
      })
      .eq("source", document.source)
      .eq("external_id", document.externalId);

    if (updateError) {
      console.warn("[summarize] Supabase update skipped:", updateError.message);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[summarize] Supabase persist failed:", error);
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const parsed = summarizeSchema.parse(body);
    const incoming = parsed.document;

    const document: Document = {
      id: incoming.id,
      externalId: incoming.externalId,
      source: incoming.source as Document["source"],
      title: incoming.title,
      documentType: incoming.documentType as Document["documentType"],
      publishedAt: incoming.publishedAt,
      modifiedAt: incoming.modifiedAt,
      organisation: incoming.organisation as Document["organisation"],
      author: incoming.author ?? null,
      summary: incoming.summary ?? "",
      bodyText: incoming.bodyText ?? "",
      sourceUrl: incoming.sourceUrl,
      topics: (incoming.topics ?? []) as Document["topics"],
      politicalParty: incoming.politicalParty ?? null,
      politician: incoming.politician ?? null,
      committee: incoming.committee ?? null,
      metadata: incoming.metadata ?? {},
      createdAt: incoming.createdAt ?? new Date().toISOString(),
      monitoringArea: incoming.monitoringArea,
      titleNl: incoming.titleNl,
      titleEn: incoming.titleEn,
      procedureId: incoming.procedureId,
      comNumber: incoming.comNumber,
      celexNumber: incoming.celexNumber,
      swdNumber: incoming.swdNumber,
      cellarUuid: incoming.cellarUuid,
      epDocumentNumber: incoming.epDocumentNumber,
      councilDocumentNumber: incoming.councilDocumentNumber,
      actId: incoming.actId,
      dossierId: incoming.dossierId,
      legislativeStage:
        incoming.legislativeStage as Document["legislativeStage"],
      procedureType: incoming.procedureType as Document["procedureType"],
      accessStatus: incoming.accessStatus as Document["accessStatus"],
      euStatus: incoming.euStatus as Document["euStatus"],
      rapporteur: incoming.rapporteur,
      politicalGroup: incoming.politicalGroup,
      voteType: incoming.voteType,
      consultationDeadline: incoming.consultationDeadline,
    };

    const result = await resolveDocumentSummary(document, {
      force: parsed.force,
    });

    const persisted = await persistSummaryBestEffort(result.document);

    return NextResponse.json({
      ok: true,
      summary: result.summary,
      source: result.source,
      provider: result.provider,
      persisted,
      document: result.document,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Samenvatting mislukt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
