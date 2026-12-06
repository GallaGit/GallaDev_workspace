"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUp, SquarePen } from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";

type Source = { type: "lead"; id: string; label: string };
type Message = {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
};
type ErrorKind = "generic" | "rateLimited" | "forbidden" | "network";

const EXAMPLE_KEYS = ["followups", "top", "stats", "city"] as const;
const MAX_INPUT = 2000;
const MAX_HISTORY = 20;

export function AssistantPage() {
  const t = useTranslations("assistant");
  const locale = useLocale();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ kind: ErrorKind; seconds?: number } | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, loading, error]);

  async function ask(question: string, history: Message[]) {
    setLoading(true);
    setError(null);
    setLastQuestion(question);
    const payload = [...history, { role: "user" as const, content: question }]
      .slice(-MAX_HISTORY)
      .map(({ role, content }) => ({ role, content }));
    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: payload,
          locale: locale === "en" ? "en" : "es",
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        reply?: unknown;
        sources?: Source[];
      } | null;
      if (res.status === 429) {
        const seconds = Number(res.headers.get("Retry-After")) || 60;
        setError({ kind: "rateLimited", seconds });
      } else if (res.status === 403) {
        setError({ kind: "forbidden" });
      } else if (!res.ok || typeof data?.reply !== "string") {
        setError({ kind: "generic" });
      } else {
        const reply = data.reply;
        setMessages((m) => [
          ...m,
          {
            id: nextId.current++,
            role: "assistant",
            content: reply,
            sources: Array.isArray(data.sources) ? data.sources : [],
          },
        ]);
        setLastQuestion(null);
      }
    } catch {
      setError({ kind: "network" });
    } finally {
      setLoading(false);
    }
  }

  function submit(text: string) {
    const question = text.trim();
    if (!question || loading) return;
    const history = messages;
    setMessages((m) => [
      ...m,
      { id: nextId.current++, role: "user", content: question },
    ]);
    setInput("");
    void ask(question, history);
  }

  function retry() {
    if (!lastQuestion || loading) return;
    const history = messages.slice(0, -1);
    void ask(lastQuestion, history);
  }

  const errorText = error
    ? error.kind === "rateLimited"
      ? t("errorRateLimited", { seconds: error.seconds ?? 60 })
      : error.kind === "forbidden"
        ? t("errorForbidden")
        : error.kind === "network"
          ? t("errorNetwork")
          : t("errorGeneric")
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Topbar title={t("title")} subtitle={t("subtitle")} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
        <div className="flex items-start gap-2">
          <div
            role="note"
            className="min-w-0 flex-1 rounded-lg border border-(--border) bg-(--panel) px-3 py-2 text-[13px] text-(--fg)"
          >
            {t("scope")}
          </div>
          {messages.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="iconSm"
              aria-label={t("clear")}
              title={t("clear")}
              disabled={loading}
              onClick={() => {
                setMessages([]);
                setError(null);
                setLastQuestion(null);
              }}
            >
              <SquarePen className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        {messages.length === 0 ? (
          <section aria-labelledby="assistant-examples">
            <h2
              id="assistant-examples"
              className="mb-2 text-[12px] font-medium text-(--muted-fg)"
            >
              {t("examplesTitle")}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {EXAMPLE_KEYS.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => submit(t(`examples.${key}`))}
                    className="rounded-md border border-(--border) bg-(--panel) px-2.5 py-1.5 text-left text-[12px] text-(--fg) transition-colors hover:bg-(--muted) focus-visible:outline-2 focus-visible:outline-(--accent) disabled:opacity-50"
                  >
                    {t(`examples.${key}`)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div
          role="log"
          aria-live="polite"
          aria-label={t("threadLabel")}
          className="flex flex-col gap-3"
        >
          {messages.map((m) => (
            <article
              key={m.id}
              data-role={m.role}
              className={
                m.role === "user"
                  ? "ml-auto max-w-[85%] rounded-lg bg-(--muted) px-3 py-2"
                  : "mr-auto max-w-[85%] rounded-lg border border-(--border) bg-(--panel) px-3 py-2"
              }
            >
              <p className="mb-0.5 text-[11px] font-medium text-(--muted-fg)">
                {m.role === "user" ? t("you") : t("assistant")}
              </p>
              <p className="whitespace-pre-wrap text-[13px] text-(--fg)">
                {m.content}
              </p>
              {m.sources && m.sources.length > 0 ? (
                <div className="mt-2">
                  <p className="mb-1 text-[11px] text-(--muted-fg)">
                    {t("sources")}
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {m.sources.map((s) => (
                      <li key={`${s.type}:${s.id}`}>
                        <Link
                          href={`/leads?lead=${encodeURIComponent(s.id)}`}
                          className="inline-block max-w-56 truncate rounded-full border border-(--border) px-2 py-0.5 text-[11px] text-(--fg) hover:bg-(--muted) focus-visible:outline-2 focus-visible:outline-(--accent)"
                        >
                          {s.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>
          ))}
          {loading ? (
            <p
              role="status"
              className="mr-auto rounded-lg border border-(--border) bg-(--panel) px-3 py-2 text-[13px] text-(--muted-fg)"
            >
              {t("thinking")}
            </p>
          ) : null}
          {errorText ? (
            <div
              role="alert"
              className="flex items-center gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[13px] text-(--fg)"
            >
              <span className="flex-1">{errorText}</span>
              {error?.kind !== "forbidden" && lastQuestion ? (
                <Button type="button" size="sm" variant="ghost" onClick={retry}>
                  {t("retry")}
                </Button>
              ) : null}
            </div>
          ) : null}
          <div ref={endRef} />
        </div>
      </div>

      <form
        className="flex shrink-0 items-end gap-2 border-t border-(--border) p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <label htmlFor="assistant-input" className="sr-only">
          {t("inputLabel")}
        </label>
        <textarea
          id="assistant-input"
          value={input}
          rows={2}
          maxLength={MAX_INPUT}
          placeholder={t("placeholder")}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit(input);
            }
          }}
          className="min-h-10 flex-1 resize-none rounded-md border border-(--border) bg-(--panel) px-3 py-2 text-[13px] text-(--fg) focus-visible:outline-2 focus-visible:outline-(--accent)"
        />
        <Button
          type="submit"
          size="icon"
          aria-label={t("send")}
          title={t("send")}
          disabled={loading || !input.trim()}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
}
