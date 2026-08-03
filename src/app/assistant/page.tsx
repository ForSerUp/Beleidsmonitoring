"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bot, Send, Sparkles, WifiOff, Zap } from "lucide-react";
import { listLists, listMonitors } from "@/lib/data/repository";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const EXAMPLE_QUESTIONS = [
  "Wat zijn de belangrijkste politieke ontwikkelingen rond biodiversiteit?",
  "Welke moties over circulaire economie zijn onlangs ingediend?",
  "Welke ministeries publiceren het meest over duurzaam inkopen?",
  "Vat de belangrijkste ontwikkelingen van deze week samen.",
];

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  live?: boolean;
  provider?: string | null;
  citations?: Array<{ title: string; url: string }>;
}

interface AskResponse {
  ok: boolean;
  answer?: string;
  live?: boolean;
  provider?: string | null;
  citations?: Array<{ title: string; url: string }>;
  error?: string;
}

function newMessageId(): string {
  return `msg-${Math.random().toString(36).slice(2, 10)}`;
}

const PROVIDER_LABEL: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
};

export default function AssistantPage() {
  const searchParams = useSearchParams();
  const initial = searchParams.get("q") ?? "";
  const [input, setInput] = useState(initial);
  const [contextType, setContextType] = useState<"none" | "monitor" | "list">(
    "none",
  );
  const [contextId, setContextId] = useState<string>("");
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Welkom bij de Beleidsmonitor-assistent. Stel een vraag over politieke en beleidsontwikkelingen. Ik doorzoek de documentcatalogus (RAG) en citeer mijn bronnen.",
    },
  ]);

  const monitors = useMemo(() => listMonitors(), []);
  const lists = useMemo(() => listLists(), []);

  async function send(question: string) {
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    const userMessage: ChatMessage = {
      id: newMessageId(),
      role: "user",
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setPending(true);

    try {
      const response = await fetch("/api/assistant/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          contextType,
          contextId: contextType !== "none" ? contextId : undefined,
        }),
      });
      const data = (await response.json()) as AskResponse;

      if (!response.ok || !data.ok || !data.answer) {
        throw new Error(data.error ?? "Kon geen antwoord ophalen");
      }

      let content = data.answer;
      if (contextType !== "none" && contextId) {
        const label =
          contextType === "monitor"
            ? monitors.find((item) => item.id === contextId)?.name
            : lists.find((item) => item.id === contextId)?.name;
        content = `Context: ${label ?? "selectie"}.\n\n${content}`;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: newMessageId(),
          role: "assistant",
          content,
          live: data.live,
          provider: data.provider,
          citations: data.citations,
        },
      ]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: newMessageId(),
          role: "assistant",
          content:
            error instanceof Error
              ? `Er ging iets mis: ${error.message}`
              : "Er ging iets mis bij het ophalen van een antwoord.",
        },
      ]);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Assistent</h1>
        <p className="text-sm text-slate-500">
          Stel vragen over documenten, monitors en lijsten. Antwoorden zijn
          gebaseerd op de documentcatalogus (RAG) met broncitaties.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="h-4 w-4 text-blue-700" />
              Voorbeeldvragen
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {EXAMPLE_QUESTIONS.map((question) => (
              <button
                key={question}
                type="button"
                disabled={pending}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-left text-xs leading-relaxed text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                onClick={() => void send(question)}
              >
                {question}
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className="flex min-h-[70vh] flex-col">
          <CardHeader className="border-b border-slate-100">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-500">Context</div>
                <Select
                  value={contextType}
                  onValueChange={(value: "none" | "monitor" | "list") => {
                    setContextType(value);
                    setContextId("");
                  }}
                >
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Geen context</SelectItem>
                    <SelectItem value="monitor">Monitor</SelectItem>
                    <SelectItem value="list">Lijst</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {contextType !== "none" && (
                <Select value={contextId} onValueChange={setContextId}>
                  <SelectTrigger className="w-[220px]">
                    <SelectValue placeholder="Selecteer…" />
                  </SelectTrigger>
                  <SelectContent>
                    {(contextType === "monitor" ? monitors : lists).map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4 p-4">
            <div className="flex-1 space-y-3 overflow-y-auto">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex gap-2 ${
                    message.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  {message.role === "assistant" && (
                    <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                      <Bot className="h-4 w-4" />
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                      message.role === "user"
                        ? "bg-blue-700 text-white"
                        : "bg-slate-100 text-slate-800"
                    }`}
                  >
                    {message.role === "assistant" && message.live !== undefined && (
                      <Badge
                        variant={message.live ? "success" : "secondary"}
                        className={cn(
                          "mb-1.5 gap-1 font-normal",
                          message.live ? "" : "text-slate-500",
                        )}
                      >
                        {message.live ? (
                          <Zap className="h-3 w-3" />
                        ) : (
                          <WifiOff className="h-3 w-3" />
                        )}
                        {message.live
                          ? `Live AI${
                              message.provider && PROVIDER_LABEL[message.provider]
                                ? ` · ${PROVIDER_LABEL[message.provider]}`
                                : ""
                            }`
                          : "Lokaal (demo)"}
                      </Badge>
                    )}
                    <div>{message.content}</div>
                    {message.citations && message.citations.length > 0 && (
                      <div className="mt-3 space-y-1 border-t border-slate-200/70 pt-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Bronnen
                        </div>
                        {message.citations.map((citation) => (
                          <a
                            key={citation.url}
                            href={citation.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-xs text-blue-700 hover:underline"
                          >
                            {citation.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {pending && (
                <div className="flex gap-2">
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <Bot className="h-4 w-4" />
                  </span>
                  <div className="max-w-[85%] rounded-2xl bg-slate-100 px-3 py-2 text-sm text-slate-500">
                    Antwoord ophalen…
                  </div>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Stel een vraag over beleid of politiek…"
                rows={2}
                disabled={pending}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send(input);
                  }
                }}
              />
              <Button
                className="self-end"
                onClick={() => void send(input)}
                disabled={pending || !input.trim()}
                aria-label="Verstuur"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
