import { NextResponse } from "next/server";
import { requireCorreoAccess } from "@/lib/api-auth";
import { withJsonErrors } from "@/lib/api-handler";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logRouteError, errorClassOf, requestIdFrom } from "@/lib/route-log";
import { readCappedJson } from "@/lib/rate-limit";
import { isUuid } from "@/lib/supabase/lead-lookup";
import { parseBlockPayload } from "@/lib/email/blocklist";

export const dynamic = "force-dynamic";

const COLUMNS = "id, kind, value, source, created_at";

function fail(requestId: string | undefined, route: string, e: unknown) {
  logRouteError({ route, status: 500, errorClass: errorClassOf(e), requestId });
  return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
}

/**
 * GET /api/email/blocked-senders — remitentes y dominios bloqueados.
 * Auth: requireCorreoAccess y RLS (Admin y Seller).
 */
async function list(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_blocked_senders")
      .select(COLUMNS)
      .order("created_at", { ascending: false });
    if (error) {
      logRouteError({
        route: "GET /api/email/blocked-senders",
        status: 500,
        errorClass: `Supabase:${error.code}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudieron cargar los bloqueos" },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, blocked: data ?? [] });
  } catch (e) {
    return fail(requestId, "GET /api/email/blocked-senders", e);
  }
}

/**
 * POST /api/email/blocked-senders — bloquea una dirección exacta o un dominio.
 * Body: { kind: "address" | "domain", value: string }. Idempotente.
 * El correo futuro de ese remitente se guarda en Spam (no se descarta).
 */
async function create(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  try {
    const read = await readCappedJson(request, 2 * 1024);
    if (!read.ok) {
      return NextResponse.json(
        { ok: false, error: "Datos del correo no válidos" },
        { status: read.status },
      );
    }
    const parsed = parseBlockPayload(read.value);
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_blocked_senders")
      .insert(parsed.value)
      .select(COLUMNS)
      .single();
    if (error && error.code !== "23505") {
      logRouteError({
        route: "POST /api/email/blocked-senders",
        status: 500,
        errorClass: `Supabase:${error.code}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudo bloquear al remitente" },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, blocked: data ?? parsed.value });
  } catch (e) {
    return fail(requestId, "POST /api/email/blocked-senders", e);
  }
}

/** DELETE /api/email/blocked-senders?id=<uuid> — desbloquea. */
async function remove(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !isUuid(id)) {
    return NextResponse.json({ ok: false, error: "Identificador no válido" }, { status: 400 });
  }
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase
      .from("email_blocked_senders")
      .delete()
      .eq("id", id);
    if (error) {
      logRouteError({
        route: "DELETE /api/email/blocked-senders",
        status: 500,
        errorClass: `Supabase:${error.code}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudo desbloquear" },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(requestId, "DELETE /api/email/blocked-senders", e);
  }
}

export const GET = withJsonErrors("GET /api/email/blocked-senders", list);
export const POST = withJsonErrors("POST /api/email/blocked-senders", create);
export const DELETE = withJsonErrors("DELETE /api/email/blocked-senders", remove);
