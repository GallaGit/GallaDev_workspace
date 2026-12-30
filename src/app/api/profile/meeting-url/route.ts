import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { getApiSession, requireApiRole } from "@/lib/api-auth";
import { parseHttpsMeetingUrl } from "@/lib/email/booking-confirmation-email";
import { clientIp, consumeRateLimit, readCappedJson } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const ROLES = ["Admin", "Seller"] as const;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OwnContext =
  | { session: NonNullable<Awaited<ReturnType<typeof getApiSession>>>; denied?: undefined }
  | { denied: NextResponse; session?: undefined };

async function ownContext(): Promise<OwnContext> {
  const denied = await requireApiRole(ROLES);
  if (denied) return { denied };
  const session = await getApiSession();
  if (!session) {
    return {
      denied: NextResponse.json(
        { ok: false, error: "No autorizado", code: "unauthenticated" },
        { status: 401 },
      ),
    };
  }
  if (!UUID_RE.test(session.id)) {
    return {
      denied: NextResponse.json(
        { ok: false, error: "Requiere una sesión de usuario real", code: "invalid_session" },
        { status: 400 },
      ),
    };
  }
  return { session };
}

/**
 * GET/PUT /api/profile/meeting-url — enlace de videollamada por defecto del
 * propio usuario. El id sale siempre de la sesión: nadie edita el de otro.
 * Body PUT: { url: string | null } (https; vacío o null lo borra).
 */
export const GET = withJsonErrors("profile.meeting-url.get", async () => {
  const ctx = await ownContext();
  if (!ctx.session) return ctx.denied;
  const { data, error } = await createSupabaseAdminClient()
    .from("profiles")
    .select("default_meeting_url")
    .eq("id", ctx.session.id)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ ok: false, error: "No se pudo leer" }, { status: 500 });
  }
  return NextResponse.json({ url: data?.default_meeting_url ?? null });
});

export const PUT = withJsonErrors("profile.meeting-url.put", async (request: Request) => {
  const ctx = await ownContext();
  if (!ctx.session) return ctx.denied;
  if (
    await consumeRateLimit("profile:meeting-url", `${ctx.session.id}:${clientIp(request)}`, {
      windowMs: 60_000,
      max: 20,
    })
  ) {
    return NextResponse.json({ ok: false, error: "Demasiadas solicitudes" }, { status: 429 });
  }
  const parsed = await readCappedJson(request, 4_096);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.status === 413 ? "Body demasiado grande" : "JSON no válido" },
      { status: parsed.status },
    );
  }
  const body = parsed.value as { url?: unknown } | null;
  if (!body || typeof body !== "object" || !("url" in body)) {
    return NextResponse.json({ error: "JSON no válido", code: "invalid_body" }, { status: 400 });
  }
  const raw = body.url;
  let url: string | null = null;
  if (raw !== null && !(typeof raw === "string" && raw.trim() === "")) {
    url = parseHttpsMeetingUrl(raw);
    if (!url) {
      return NextResponse.json(
        { error: "El enlace debe ser una URL https válida", code: "invalid_url" },
        { status: 400 },
      );
    }
  }
  const { error } = await createSupabaseAdminClient()
    .from("profiles")
    .update({ default_meeting_url: url })
    .eq("id", ctx.session.id);
  if (error) {
    return NextResponse.json({ ok: false, error: "No se pudo guardar" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, url });
});
