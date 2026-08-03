/**
 * Server-only LLM caller. Never import this from a "use client" file — it
 * reads secret API keys from the environment.
 */

import { formatDocForContext } from "@/lib/assistant/rag";
import type { MonitoringArea, SearchResult } from "@/lib/types";

export type LlmProvider = "openai" | "anthropic";

export interface LiveAnswer {
  answer: string;
  provider: LlmProvider;
}

export interface DocumentSummaryInput {
  title: string;
  bodyText: string;
  existingSummary?: string;
  monitoringArea: MonitoringArea;
  documentType?: string;
  organisation?: string | null;
  comNumber?: string | null;
  celexNumber?: string | null;
  procedureId?: string | null;
  legislativeStage?: string | null;
  rapporteur?: string | null;
  titleNl?: string | null;
  titleEn?: string | null;
}

export interface DocumentSummaryResult {
  summary: string;
  provider: LlmProvider;
}

function buildSystemPrompt(results: SearchResult[]): string {
  const context = results
    .map((result, index) => formatDocForContext(result.document, index))
    .join("\n\n");

  return [
    "Je bent de Beleidsmonitor-assistent voor Nederlandse politiek en beleid.",
    "Beantwoord de vraag van de gebruiker uitsluitend op basis van de onderstaande brondocumenten uit de catalogus.",
    "Schrijf in het Nederlands, wees bondig en concreet, en verwijs naar bronnen met hun nummer tussen vierkante haken, bijvoorbeeld [1].",
    "Als de brondocumenten onvoldoende informatie bevatten om de vraag te beantwoorden, geef dat expliciet aan.",
    "",
    context ? `Brondocumenten:\n${context}` : "Er zijn geen brondocumenten gevonden voor deze vraag.",
  ].join("\n");
}

async function callOpenAi(
  question: string,
  system: string,
  apiKey: string,
): Promise<string> {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: question },
      ],
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`OpenAI-fout (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error("Leeg antwoord ontvangen van OpenAI");
  return answer;
}

async function callAnthropic(
  question: string,
  system: string,
  apiKey: string,
): Promise<string> {
  const model = process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-20241022";
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: question }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Anthropic-fout (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ text?: string }>;
  };
  const answer = data.content?.[0]?.text?.trim();
  if (!answer) throw new Error("Leeg antwoord ontvangen van Anthropic");
  return answer;
}

/**
 * Returns a live, LLM-generated answer when OPENAI_API_KEY or
 * ANTHROPIC_API_KEY is configured, otherwise null (caller should fall back
 * to a simulated answer).
 */
export async function generateLiveAnswer(
  question: string,
  results: SearchResult[],
): Promise<LiveAnswer | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!openaiKey && !anthropicKey) return null;

  const system = buildSystemPrompt(results);

  if (openaiKey) {
    const answer = await callOpenAi(question, system, openaiKey);
    return { answer, provider: "openai" };
  }

  const answer = await callAnthropic(question, system, anthropicKey!);
  return { answer, provider: "anthropic" };
}

function truncateForPrompt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars).trim()}…`;
}

function buildNlSummarySystemPrompt(input: DocumentSummaryInput): string {
  return [
    "Je bent een redacteur voor Beleidsmonitor (Nederlandse beleids- en parlementaire monitoring).",
    "Schrijf een korte, professionele samenvatting in het Nederlands (2 tot 4 zinnen, maximaal ~80 woorden).",
    "Gebruik correct parlementair en ambtelijk jargon waar passend: Kamerbrief, beslisnota, motie, amendement, wetsvoorstel, nota van wijziging, Kamerstuk, Aanhangsel Handelingen, schriftelijke vragen, commissievoorzitter, rapporteur (NL), VSO, wetgevingsoverleg, etc.",
    "Wees feitelijk en neutraal. Verzin geen procedures, besluiten of cijfers die niet in de tekst staan.",
    "Herhaal niet alleen de titel. Geen opsommingen, geen markdown, geen inleiding als 'Samenvatting:'.",
    "",
    `Titel: ${input.title}`,
    input.documentType ? `Documenttype: ${input.documentType}` : "",
    input.organisation ? `Organisatie: ${input.organisation}` : "",
    input.existingSummary
      ? `Bestaande onderwerpsregel (niet herhalen als enige inhoud): ${truncateForPrompt(input.existingSummary, 300)}`
      : "",
    "",
    "Brontekst:",
    truncateForPrompt(input.bodyText || input.existingSummary || input.title, 6000),
  ]
    .filter(Boolean)
    .join("\n");
}

function buildEuSummarySystemPrompt(input: DocumentSummaryInput): string {
  return [
    "Je bent een redacteur voor Beleidsmonitor (Europese wetgevings- en beleidsmonitoring).",
    "Schrijf een korte, professionele samenvatting in het Nederlands (2 tot 4 zinnen, maximaal ~80 woorden).",
    "Gebruik correct EU-wetgevingsjargon waar passend: COM-voorstel, CELEX, Ordinary Legislative Procedure / medebeslissing (COD), trilogue, rapporteur, schaduwrapporteur, EP-commissie, Raad van de EU, gedelegeerde handeling, uitvoeringshandeling, Publicatieblad (PB/OJ), interinstitutioneel akkoord, Have Your Say, CWP, etc.",
    "Noem relevante identifiers (COM, CELEX, procedure-ID) alleen als ze in de input staan en inhoudelijk helpen.",
    "Wees feitelijk en neutraal. Verzin geen stemuitslagen, trilogues of adopties die niet uit de tekst blijken.",
    "Herhaal niet alleen de titel. Geen opsommingen, geen markdown, geen inleiding als 'Samenvatting:'.",
    "",
    `Titel: ${input.title}`,
    input.titleNl ? `Titel (NL): ${input.titleNl}` : "",
    input.titleEn ? `Titel (EN): ${input.titleEn}` : "",
    input.documentType ? `Documenttype: ${input.documentType}` : "",
    input.organisation ? `Instelling: ${input.organisation}` : "",
    input.comNumber ? `COM: ${input.comNumber}` : "",
    input.celexNumber ? `CELEX: ${input.celexNumber}` : "",
    input.procedureId ? `Procedure: ${input.procedureId}` : "",
    input.legislativeStage ? `Wetgevingsfase: ${input.legislativeStage}` : "",
    input.rapporteur ? `Rapporteur: ${input.rapporteur}` : "",
    input.existingSummary
      ? `Bestaande metadata-samenvatting (niet herhalen als enige inhoud): ${truncateForPrompt(input.existingSummary, 300)}`
      : "",
    "",
    "Brontekst:",
    truncateForPrompt(input.bodyText || input.existingSummary || input.title, 6000),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Generates a short professional document summary (NL or EU jargon).
 * Returns null when no API key is configured.
 */
export async function generateDocumentSummary(
  input: DocumentSummaryInput,
): Promise<DocumentSummaryResult | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!openaiKey && !anthropicKey) return null;

  const system =
    input.monitoringArea === "EU"
      ? buildEuSummarySystemPrompt(input)
      : buildNlSummarySystemPrompt(input);
  const user =
    "Geef alleen de samenvatting (2–4 zinnen), zonder voorwoord of opsommingstekens.";

  if (openaiKey) {
    const summary = await callOpenAi(user, system, openaiKey);
    return { summary: cleanSummaryOutput(summary), provider: "openai" };
  }

  const summary = await callAnthropic(user, system, anthropicKey!);
  return { summary: cleanSummaryOutput(summary), provider: "anthropic" };
}

function cleanSummaryOutput(raw: string): string {
  return raw
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*(samenvatting|summary)\s*[:\-–]\s*/i, "")
    .replace(/^["“]|["”]$/g, "")
    .trim();
}
