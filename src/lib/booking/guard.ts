import { NextResponse } from "next/server";
import { bearerMatches, ingestSecrets, readBearer } from "@/lib/ingest/bearer";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";
import { isVisitorRequest } from "@/lib/demo/visitor-request";
import { visitorDeniedResponse } from "@/lib/demo/gate";
import { logRouteError } from "@/lib/route-log";

/** Mismo patrón de auth que POST /api/ingest/lead (visitante, 503, 401, 429). */
export async function guardIngest(
  request: Request,
  opts: { route: string; namespace: string; max: number; requestId?: string },
): Promise<NextResponse | null> {
  if (await isVisitorRequest()) return visitorDeniedResponse();
  const secret = ingestSecrets().form;
  if (!secret) {
    logRouteError({
      route: opts.route,
      status: 503,
      errorClass: "NotConfigured",
      requestId: opts.requestId,
    });
    return NextResponse.json({ ok: false, error: "Ingesta no configurada" }, { status: 503 });
  }
  if (!bearerMatches(readBearer(request), secret)) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }
  if (
    await consumeRateLimit(opts.namespace, clientIp(request), { windowMs: 60_000, max: opts.max })
  ) {
    return NextResponse.json(
      { ok: false, error: "Demasiadas solicitudes. Inténtalo más tarde." },
      { status: 429 },
    );
  }
  return null;
}
