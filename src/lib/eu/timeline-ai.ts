import { EU_DOCUMENT_TYPE_LABELS, LEGISLATIVE_STAGE_LABELS } from "@/lib/eu/constants";
import type {
  Document,
  DossierTimelineEvent,
  EuDocumentType,
  LegislativeDossier,
  LegislativeStage,
} from "@/lib/types";
import { buildTimelineFromDocuments } from "@/lib/eu/timeline";

export interface TimelineEnrichInput {
  dossierId: string;
  dossierTitle?: string;
  documents: Array<{
    id: string;
    title: string;
    titleNl?: string | null;
    titleEn?: string | null;
    documentType: string;
    publishedAt: string;
    sourceUrl: string;
    organisation?: string | null;
    legislativeStage?: string | null;
    celexNumber?: string | null;
    procedureId?: string | null;
  }>;
}

export interface TimelineEnrichResult {
  events: DossierTimelineEvent[];
  aiUsed: boolean;
  provider?: "openai" | "anthropic";
}

interface AiTimelineItem {
  documentId: string;
  eventType?: string;
  description?: string;
  date?: string;
}

const VALID_STAGES = new Set<string>([
  "preparatory",
  "consultation",
  "commission_proposal",
  "european_parliament",
  "council",
  "trilogue",
  "provisional_agreement",
  "formal_adoption",
  "publication",
  "entry_into_force",
  "delegated_acts",
  "implementing_acts",
]);

function ruleBasedFallback(
  dossier: LegislativeDossier,
  documents: Document[],
): DossierTimelineEvent[] {
  return buildTimelineFromDocuments(dossier, documents);
}

function buildAiSystemPrompt(dossierTitle: string, docs: TimelineEnrichInput["documents"]): string {
  const docList = docs
    .map(
      (doc, index) =>
        `[${index + 1}] id=${doc.id}\n` +
        `  datum=${doc.publishedAt.slice(0, 10)}\n` +
        `  type=${doc.documentType}\n` +
        `  titel=${doc.title}\n` +
        `  bron=${doc.sourceUrl}\n` +
        `  instelling=${doc.organisation ?? "onbekend"}`,
    )
    .join("\n\n");

  return [
    "Je classificeert officiële EU-dossierdocumenten in een tijdlijn.",
    "BELANGRIJK: Maak GEEN nieuwe gebeurtenissen. Elke output-regel moet exact één bestaand documentId uit de input gebruiken.",
    "Schrijf korte Nederlandse titels/beschrijvingen (max 120 tekens) op basis van de documentmetadata.",
    "Kies eventType uit: preparatory, consultation, commission_proposal, european_parliament, council, trilogue, provisional_agreement, formal_adoption, publication, delegated_acts, implementing_acts.",
    "Sorteer chronologisch op datum (oud → nieuw).",
    `Dossier: ${dossierTitle}`,
    "",
    "Documenten:",
    docList,
    "",
    'Antwoord ALLEEN met JSON: {"events":[{"documentId":"...","eventType":"...","description":"...","date":"YYYY-MM-DD"}]}',
  ].join("\n");
}

async function callOpenAiTimeline(system: string, apiKey: string): Promise<string> {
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
        {
          role: "user",
          content:
            "Classificeer elk document in de tijdlijn. Gebruik alleen documentId-waarden uit de input.",
        },
      ],
      temperature: 0.2,
      response_format: { type: "json_object" },
    }),
  });
  if (!response.ok) {
    throw new Error(`OpenAI timeline HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("Leeg AI-antwoord voor tijdlijn");
  return content;
}

async function callAnthropicTimeline(system: string, apiKey: string): Promise<string> {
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
      max_tokens: 2048,
      system,
      messages: [
        {
          role: "user",
          content:
            "Classificeer elk document. Antwoord alleen met JSON {\"events\":[...]} — geen extra tekst.",
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Anthropic timeline HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    content?: Array<{ text?: string }>;
  };
  const content = data.content?.[0]?.text?.trim();
  if (!content) throw new Error("Leeg AI-antwoord voor tijdlijn");
  return content;
}

function parseAiTimelineJson(raw: string): AiTimelineItem[] {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch?.[0] ?? raw) as {
    events?: AiTimelineItem[];
  };
  return parsed.events ?? [];
}

function validateAndBuildEvents(
  dossierId: string,
  items: AiTimelineItem[],
  docsById: Map<string, TimelineEnrichInput["documents"][number]>,
): DossierTimelineEvent[] {
  const events: DossierTimelineEvent[] = [];

  for (const item of items) {
    const doc = docsById.get(item.documentId);
    if (!doc) continue;

    const eventType =
      item.eventType && VALID_STAGES.has(item.eventType)
        ? item.eventType
        : doc.legislativeStage && VALID_STAGES.has(doc.legislativeStage)
          ? doc.legislativeStage
          : doc.documentType;

    const typeLabel =
      EU_DOCUMENT_TYPE_LABELS[doc.documentType as EuDocumentType] ??
      LEGISLATIVE_STAGE_LABELS[eventType as LegislativeStage] ??
      String(doc.documentType);

    const description =
      item.description?.trim() ||
      `${typeLabel}: ${doc.titleNl ?? doc.title}`;

    events.push({
      id: `tl-${dossierId}-${doc.id}`,
      dossierId,
      date: (item.date ?? doc.publishedAt).slice(0, 10),
      eventType,
      description,
      institution: (doc.organisation as DossierTimelineEvent["institution"]) ?? null,
      documentId: doc.id,
      officialSourceUrl: doc.sourceUrl,
      sourceUrl: doc.sourceUrl,
      aiEnhanced: Boolean(item.description?.trim()),
    });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Builds a grounded dossier timeline. Uses AI classification when an API key
 * is configured; otherwise falls back to rule-based mapping.
 */
export async function enrichDossierTimeline(
  input: TimelineEnrichInput,
): Promise<TimelineEnrichResult> {
  const docsById = new Map(input.documents.map((doc) => [doc.id, doc]));

  if (input.documents.length === 0) {
    return { events: [], aiUsed: false };
  }

  const dossierStub: LegislativeDossier = {
    id: input.dossierId,
    title: input.dossierTitle ?? "EU-dossier",
    titleNl: null,
    titleEn: null,
    summary: "",
    status: "in_progress",
    currentStage: "commission_proposal",
    latestDevelopment: "",
    latestDevelopmentDate: new Date().toISOString(),
    procedureId: "onbekend",
    procedureType: "ordinary_legislative_procedure",
    comNumber: null,
    celexNumber: null,
    institutions: [],
    responsibleCommittee: null,
    rapporteur: null,
    rapporteurGroup: null,
    policyAreas: [],
    nextDeadline: null,
    nextDeadlineLabel: null,
    linkedDocumentIds: input.documents.map((d) => d.id),
    linkedVoteDocumentIds: [],
    linkedDelegatedActIds: [],
    linkedImplementingActIds: [],
    identifiers: [],
    timeline: [],
    officialSourceUrls: input.documents.map((d) => d.sourceUrl),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const asDocuments = input.documents.map(
    (doc) =>
      ({
        ...doc,
        externalId: doc.id,
        source: "eur_lex",
        modifiedAt: doc.publishedAt,
        author: null,
        summary: doc.title,
        bodyText: doc.title,
        topics: [],
        politicalParty: null,
        politician: null,
        committee: null,
        metadata: {},
        createdAt: doc.publishedAt,
        monitoringArea: "EU",
        dossierId: input.dossierId,
      }) as Document,
  );

  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  if (!openaiKey && !anthropicKey) {
    return {
      events: ruleBasedFallback(dossierStub, asDocuments),
      aiUsed: false,
    };
  }

  try {
    const system = buildAiSystemPrompt(
      input.dossierTitle ?? dossierStub.title,
      input.documents,
    );
    const raw = openaiKey
      ? await callOpenAiTimeline(system, openaiKey)
      : await callAnthropicTimeline(system, anthropicKey!);

    const parsed = parseAiTimelineJson(raw);
    const validated = validateAndBuildEvents(input.dossierId, parsed, docsById);

    if (validated.length === 0) {
      return {
        events: ruleBasedFallback(dossierStub, asDocuments),
        aiUsed: false,
      };
    }

    // Ensure every linked doc with valid source appears (AI may skip some)
    const covered = new Set(validated.map((e) => e.documentId));
    const ruleEvents = ruleBasedFallback(dossierStub, asDocuments).filter(
      (event) => !covered.has(event.documentId ?? ""),
    );

    return {
      events: [...validated, ...ruleEvents].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
      aiUsed: true,
      provider: openaiKey ? "openai" : "anthropic",
    };
  } catch (error) {
    console.warn("[timeline-ai] fallback to rule-based:", error);
    return {
      events: ruleBasedFallback(dossierStub, asDocuments),
      aiUsed: false,
    };
  }
}

export { buildTimelineFromDocuments };
