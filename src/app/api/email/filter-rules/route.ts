import { NextResponse } from "next/server";
import { requireCorreoAccess } from "@/lib/api-auth";
import { withJsonErrors } from "@/lib/api-handler";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logRouteError, errorClassOf, requestIdFrom } from "@/lib/route-log";
import { readCappedJson } from "@/lib/rate-limit";
import { isUuid } from "@/lib/supabase/lead-lookup";
import { parseFilterPayload } from "@/lib/email/filter-rules";

export const dynamic = "force-dynamic";

const COLUMNS = "id, field, value, action, created_at";
const BAD_BODY = { ok: false, error: "Datos de la regla no válidos" };

function fail(requestId: string | undefined, route: string, e: unknown) {
  logRouteError({ route, status: 500, errorClass: errorClassOf(e), requestId });
  return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
}

function dbFail(
  requestId: string | undefined,
  route: string,
  code: string | undefined,
  message: string,
) {
  logRouteError({ route, status: 500, errorClass: `Supabase:${code}`, requestId });
  return NextResponse.json({ ok: false, error: message }, { status: 500 });
}

/**
 * /api/email/filter-rules — reglas «si remitente / dominio / asunto contiene X →
 * Spam o Papelera», aplicadas en el webhook de entrada.
 * Auth: requireCorreoAccess (Admin y Seller, como los bloqueos) y RLS.
 */
async function list(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_filter_rules")
      .select(COLUMNS)
      .order("created_at", { ascending: true });
    if (error) {
      return dbFail(requestId, "GET /api/email/filter-rules", error.code, "No se pudieron cargar las reglas");
    }
    return NextResponse.json({ ok: true, rules: data ?? [] });
  } catch (e) {
    return fail(requestId, "GET /api/email/filter-rules", e);
  }
}

async function create(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  try {
    const read = await readCappedJson(request, 2 * 1024);
    if (!read.ok) return NextResponse.json(BAD_BODY, { status: read.status });
    const parsed = parseFilterPayload(read.value);
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_filter_rules")
      .insert(parsed.value)
      .select(COLUMNS)
      .single();
    if (error?.code === "23505") {
      return NextResponse.json(
        { ok: false, error: "Ya existe una regla con ese campo y texto" },
        { status: 409 },
      );
    }
    if (error) {
      return dbFail(requestId, "POST /api/email/filter-rules", error.code, "No se pudo crear la regla");
    }
    return NextResponse.json({ ok: true, rule: data });
  } catch (e) {
    return fail(requestId, "POST /api/email/filter-rules", e);
  }
}

/** PATCH ?id=<uuid> — edita campo, texto y acción (el cuerpo es una regla completa). */
async function update(request: Request) {
  const denied = await requireCorreoAccess();
  if (denied) return denied;
  const requestId = requestIdFrom(request);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !isUuid(id)) {
    return NextResponse.json({ ok: false, error: "Identificador no válido" }, { status: 400 });
  }
  try {
    const read = await readCappedJson(request, 2 * 1024);
    if (!read.ok) return NextResponse.json(BAD_BODY, { status: read.status });
    const parsed = parseFilterPayload(read.value);
    if (!parsed.ok) {
      return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_filter_rules")
      .update(parsed.value)
      .eq("id", id)
      .select(COLUMNS)
      .maybeSingle();
    if (error?.code === "23505") {
      return NextResponse.json(
        { ok: false, error: "Ya existe una regla con ese campo y texto" },
        { status: 409 },
      );
    }
    if (error) {
      return dbFail(requestId, "PATCH /api/email/filter-rules", error.code, "No se pudo guardar la regla");
    }
    if (!data) {
      return NextResponse.json({ ok: false, error: "Regla no encontrada" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, rule: data });
  } catch (e) {
    return fail(requestId, "PATCH /api/email/filter-rules", e);
  }
}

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
    const { error } = await supabase.from("email_filter_rules").delete().eq("id", id);
    if (error) {
      return dbFail(requestId, "DELETE /api/email/filter-rules", error.code, "No se pudo borrar la regla");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(requestId, "DELETE /api/email/filter-rules", e);
  }
}

export const GET = withJsonErrors("GET /api/email/filter-rules", list);
export const POST = withJsonErrors("POST /api/email/filter-rules", create);
export const PATCH = withJsonErrors("PATCH /api/email/filter-rules", update);
export const DELETE = withJsonErrors("DELETE /api/email/filter-rules", remove);
