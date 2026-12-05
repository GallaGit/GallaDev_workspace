import { NextResponse } from "next/server";
import { getApiSession, requireApiRole } from "@/lib/api-auth";
import {
  logAssistantBlocked,
  logAssistantQueried,
  logAssistantToolCalled,
} from "@/lib/audit/events";
import {
  MAX_BODY_BYTES,
  assistantRateLimited,
  assistantRateLimitedResponse,
  chatRequestSchema,
  detectBlockedIntent,
  refusalMessage,
  runAssistant,
} from "@/lib/assistant";
import { readCappedJson } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function error(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: message, code }, { status });
}

export async function POST(request: Request) {
  const denied = await requireApiRole(["Admin", "Seller", "Viewer"]);
  if (denied) return denied;
  const user = await getApiSession();
  if (!user) return error(401, "unauthenticated", "No autorizado");

  if (await assistantRateLimited(user.id)) {
    await logAssistantBlocked(user, "rate_limited");
    return assistantRateLimitedResponse();
  }

  const raw = await readCappedJson(request, MAX_BODY_BYTES);
  if (!raw.ok) {
    return raw.status === 413
      ? error(413, "payload_too_large", "Petición demasiado grande")
      : error(400, "invalid_json", "JSON no válido");
  }
  const parsed = chatRequestSchema.safeParse(raw.value);
  if (!parsed.success) {
    return error(400, "invalid_request", "Petición no válida");
  }
  const { messages, locale } = parsed.data;

  const lastUser = messages[messages.length - 1].content;
  const blocked = detectBlockedIntent(lastUser);
  if (blocked) {
    await logAssistantBlocked(user, blocked);
    return NextResponse.json({
      reply: refusalMessage(blocked, locale),
      sources: [],
    });
  }

  let client;
  try {
    client = await createSupabaseServerClient();
  } catch {
    return error(503, "assistant_unavailable", "Asistente no disponible");
  }

  const outcome = await runAssistant({
    messages,
    client,
    user: { id: user.id, role: user.role },
    locale,
  });

  for (const run of outcome.toolRuns) {
    await logAssistantToolCalled(user, run);
  }
  await logAssistantQueried(user, {
    model: outcome.model,
    success: outcome.success,
    toolCount: outcome.toolRuns.length,
    latencyMs: outcome.latencyMs,
  });

  if (!outcome.success) {
    return NextResponse.json(
      { ok: false, code: "assistant_failed", error: outcome.reply },
      { status: 502 },
    );
  }
  return NextResponse.json({ reply: outcome.reply, sources: outcome.sources });
}
