import { NextResponse } from "next/server";
import { consumeRateLimit } from "@/lib/rate-limit";

/** Espacio propio, independiente de `ai:analyze`. */
export const ASSISTANT_RATE_NAMESPACE = "ai:assistant";
export const ASSISTANT_RATE_WINDOW_MS = 60 * 1000;
export const ASSISTANT_RATE_MAX = 20;

/** true si el usuario superó el cupo del asistente. */
export function assistantRateLimited(userId: string): Promise<boolean> {
  return consumeRateLimit(ASSISTANT_RATE_NAMESPACE, userId, {
    windowMs: ASSISTANT_RATE_WINDOW_MS,
    max: ASSISTANT_RATE_MAX,
  });
}

export function assistantRateLimitedResponse(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: "Demasiadas solicitudes al asistente. Inténtalo en un minuto.",
      code: "rate_limited",
    },
    {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(ASSISTANT_RATE_WINDOW_MS / 1000)) },
    },
  );
}
