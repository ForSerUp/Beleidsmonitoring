import { NextResponse } from "next/server";
import { z } from "zod";
import { buildSimulatedAnswer, retrieveRelevantDocuments } from "@/lib/assistant/rag";
import { generateLiveAnswer } from "@/lib/assistant/llm";
import {
  filtersFromMonitor,
  getAllDocuments,
  getListDocuments,
  getMonitors,
} from "@/lib/data/repository";
import { searchDocuments } from "@/lib/search/search-service";
import type { Document } from "@/lib/types";

export const runtime = "nodejs";

const askSchema = z.object({
  question: z.string().min(1, "Vraag mag niet leeg zijn"),
  contextType: z.enum(["none", "monitor", "list"]).optional().default("none"),
  contextId: z.string().optional(),
});

function poolForContext(
  contextType: "none" | "monitor" | "list",
  contextId: string | undefined,
): Document[] {
  const allDocuments = getAllDocuments();
  if (!contextId) return allDocuments;

  if (contextType === "list") {
    const documentIds = new Set(
      getListDocuments(contextId).map((entry) => entry.documentId),
    );
    if (documentIds.size === 0) return allDocuments;
    return allDocuments.filter((doc) => documentIds.has(doc.id));
  }

  if (contextType === "monitor") {
    const monitor = getMonitors().find((item) => item.id === contextId);
    if (!monitor) return allDocuments;
    const filters = filtersFromMonitor(monitor);
    const scoped = searchDocuments(
      allDocuments,
      monitor.query,
      { ...filters, minimumContextScore: 0 },
      "newest",
    ).results.map((result) => result.document);
    return scoped.length > 0 ? scoped : allDocuments;
  }

  return allDocuments;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = askSchema.parse(body);

    const pool = poolForContext(parsed.contextType, parsed.contextId);
    const results = retrieveRelevantDocuments(parsed.question, pool, 5);

    let live: { answer: string; provider: string } | null = null;
    try {
      live = await generateLiveAnswer(parsed.question, results);
    } catch (error) {
      console.error(
        "[assistant] Live AI-aanroep mislukt, val terug op lokaal antwoord:",
        error,
      );
    }

    const answer = live?.answer ?? buildSimulatedAnswer(parsed.question, results);

    return NextResponse.json({
      ok: true,
      answer,
      live: Boolean(live),
      provider: live?.provider ?? null,
      citations: results.map((result) => ({
        title: result.document.title,
        url: result.document.sourceUrl,
      })),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Vraag kon niet worden verwerkt";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
