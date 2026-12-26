import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { createEvent } from "@/lib/events/event-service";
import {
  BAD_JSON,
  EVENT_WRITE_ROLES,
  badJsonResponse,
  eventRouteContext,
  readJson,
  resultResponse,
} from "@/lib/events/route-helpers";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/events — crea un evento (Admin; Seller con acceso al lead o sin lead). */
export const POST = withJsonErrors("events.create", async (request: Request) => {
  const ctx = await eventRouteContext(EVENT_WRITE_ROLES);
  if (ctx instanceof NextResponse) return ctx;
  if (
    await consumeRateLimit("events:create", `${ctx.session.id}:${clientIp(request)}`, {
      windowMs: 60_000,
      max: 60,
    })
  ) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes", code: "rate_limited" },
      { status: 429 },
    );
  }
  const body = await readJson(request);
  if (body === BAD_JSON) return badJsonResponse();
  const result = await createEvent(ctx.deps, ctx.session, body);
  return resultResponse(result.ok ? { ok: true, data: { event: result.data } } : result, 201);
});
