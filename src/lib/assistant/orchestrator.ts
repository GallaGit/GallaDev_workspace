import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ChatCompletion,
  ChatCompletionMessageParam,
} from "groq-sdk/resources/chat/completions";
import type { AppRole } from "@/lib/auth";
import { getConfiguredGroqModel, getGroqClient } from "@/lib/ai/groq-client";
import type { AssistantLocale } from "./guard";
import {
  LLM_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS,
  MAX_TOOL_STEPS,
  buildSystemPrompt,
} from "./prompt";
import { newFenceId } from "./sanitize";
import { createA1Registry, type AssistantSource, type ToolRegistry } from "./tools";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export interface ToolRun {
  tool: string;
  success: boolean;
  latencyMs: number;
  rowCount: number;
  leadId: string | null;
}

export interface AssistantOutcome {
  reply: string;
  sources: AssistantSource[];
  model: string;
  success: boolean;
  toolRuns: ToolRun[];
  latencyMs: number;
}

export type CompletionFn = (args: {
  model: string;
  messages: ChatCompletionMessageParam[];
  tools: ReturnType<ToolRegistry["llmTools"]>;
  allowTools: boolean;
}) => Promise<ChatCompletion>;

const MAX_CALLS_PER_STEP = 3;
const MAX_SOURCES = 20;

const defaultCompletion: CompletionFn = ({ model, messages, tools, allowTools }) =>
  getGroqClient().chat.completions.create(
    {
      model,
      messages,
      temperature: 0.2,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
      reasoning_effort: "low",
      stream: false,
      ...(allowTools && tools.length
        ? { tools, tool_choice: "auto" as const, parallel_tool_calls: false }
        : {}),
    },
    { timeout: LLM_TIMEOUT_MS },
  );

const FALLBACK: Record<AssistantLocale, string> = {
  es: "No pude completar la consulta ahora mismo. No he leído datos fiables, así que prefiero no darte una respuesta. Inténtalo de nuevo en un momento.",
  en: "I couldn't complete the request right now. I couldn't read reliable data, so I'd rather not give you an answer. Please try again in a moment.",
};

export async function runAssistant(input: {
  messages: ChatTurn[];
  client: SupabaseClient;
  user: { id: string; role: AppRole };
  locale?: AssistantLocale;
  registry?: ToolRegistry;
  completion?: CompletionFn;
}): Promise<AssistantOutcome> {
  const started = Date.now();
  const locale = input.locale ?? "es";
  const registry = input.registry ?? createA1Registry();
  const completion = input.completion ?? defaultCompletion;
  const fenceId = newFenceId();
  const toolRuns: ToolRun[] = [];
  const sources = new Map<string, AssistantSource>();
  let model = "unknown";

  const fail = (): AssistantOutcome => ({
    reply: FALLBACK[locale],
    sources: [],
    model,
    success: false,
    toolRuns,
    latencyMs: Date.now() - started,
  });

  try {
    model = getConfiguredGroqModel();
    const tools = registry.llmTools(input.user.role);
    const messages: ChatCompletionMessageParam[] = [
      { role: "system", content: buildSystemPrompt(fenceId, locale) },
      ...input.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    for (let step = 0; step <= MAX_TOOL_STEPS; step++) {
      const allowTools = step < MAX_TOOL_STEPS;
      const res = await completion({ model, messages, tools, allowTools });
      const msg = res.choices[0]?.message;
      if (!msg) return fail();
      const calls = allowTools ? (msg.tool_calls ?? []) : [];

      if (calls.length === 0) {
        const reply = (msg.content ?? "").trim();
        if (!reply) return fail();
        return {
          reply,
          sources: [...sources.values()].slice(0, MAX_SOURCES),
          model,
          success: true,
          toolRuns,
          latencyMs: Date.now() - started,
        };
      }

      const used = calls.slice(0, MAX_CALLS_PER_STEP);
      messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: used });
      for (const call of used) {
        const t0 = Date.now();
        let args: unknown = {};
        let result;
        try {
          args = JSON.parse(call.function.arguments || "{}");
          result = await registry.execute(call.function.name, args, {
            client: input.client,
            user: input.user,
            fenceId,
          });
        } catch {
          result = { ok: false as const, error: "invalid_input" as const };
        }
        const latencyMs = Date.now() - t0;
        if (result.ok) {
          for (const s of result.sources) sources.set(`${s.type}:${s.id}`, s);
        }
        toolRuns.push({
          tool: call.function.name,
          success: result.ok,
          latencyMs,
          rowCount: result.ok ? result.rowCount : 0,
          leadId:
            result.ok && call.function.name === "leads_get" && result.sources[0]
              ? result.sources[0].id
              : null,
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(
            result.ok
              ? { ok: true, rowCount: result.rowCount, truncated: result.truncated ?? false, data: result.data }
              : { ok: false, error: result.error },
          ),
        });
      }
    }
    return fail();
  } catch {
    return fail();
  }
}
