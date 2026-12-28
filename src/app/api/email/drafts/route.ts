import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCorreoActor } from "@/lib/api-auth";
import { allowedMailboxesForUser } from "@/lib/email/mailbox-access";
import { withJsonErrors } from "@/lib/api-handler";
import { parseDraftBody } from "@/lib/email/email-payload";
import { isUuid } from "@/lib/supabase/lead-lookup";
import { EMAIL_JSON_MAX_BYTES } from "@/lib/email/limits";
import { logRouteError, errorClassOf, requestIdFrom } from "@/lib/route-log";
import { clientIp, consumeRateLimit, readCappedJson } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const DRAFT_COLUMNS =
  "id, mailbox_address, to_address, cc_address, bcc_address, subject, body_text, lead_id, thread_id, reply_mode, created_at, updated_at";

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 30;

/**
 * GET /api/email/drafts — lista de borradores de mensaje nuevo (Admin o Seller).
 * GET /api/email/drafts?threadId=<uuid> — borrador de respuesta de ese hilo (o null).
 * GET /api/email/drafts?leadId=<uuid> — borrador de mensaje nuevo de ese lead (o null).
 * POST /api/email/drafts — crear o actualizar borrador. Con `threadId`, upsert
 * del único borrador de respuesta de ese hilo. Con `upsertByLead` y `leadId`,
 * upsert del único borrador de mensaje nuevo de ese lead. Si `leadId` no
 * viene en un update, no se toca lead_id.
 */
async function listDrafts(request: Request) {
  const { actor, denied } = await requireCorreoActor();
  if (denied) return denied;
  const allowed = allowedMailboxesForUser(actor);
  const requestId = requestIdFrom(request);

  try {
    const supabase = await createSupabaseServerClient();
    const params = new URL(request.url).searchParams;
    const threadId = params.get("threadId");
    const leadId = params.get("leadId");
    if (threadId !== null && leadId !== null) {
      return NextResponse.json(
        { ok: false, error: "Campo no permitido" },
        { status: 400 },
      );
    }
    if (leadId !== null) {
      if (!isUuid(leadId)) {
        return NextResponse.json(
          { ok: false, error: "Identificador no válido" },
          { status: 400 },
        );
      }
      const { data: rows, error: leadErr } = await supabase
        .from("email_drafts")
        .select(DRAFT_COLUMNS)
        .eq("lead_id", leadId)
        .is("thread_id", null)
        .in("mailbox_address", allowed)
        .order("updated_at", { ascending: false })
        .limit(1);
      if (leadErr) {
        logRouteError({
          route: "GET /api/email/drafts",
          status: 500,
          errorClass: `Supabase:${leadErr.code}`,
          requestId,
        });
        return NextResponse.json(
          { ok: false, error: "No se pudo cargar el borrador" },
          { status: 500 },
        );
      }
      return NextResponse.json({ ok: true, draft: rows?.[0] ?? null });
    }
    if (threadId !== null) {
      if (!isUuid(threadId)) {
        return NextResponse.json(
          { ok: false, error: "Identificador no válido" },
          { status: 400 },
        );
      }
      const { data: one, error: oneErr } = await supabase
        .from("email_drafts")
        .select(DRAFT_COLUMNS)
        .eq("thread_id", threadId)
        .in("mailbox_address", allowed)
        .maybeSingle();
      if (oneErr) {
        logRouteError({
          route: "GET /api/email/drafts",
          status: 500,
          errorClass: `Supabase:${oneErr.code}`,
          requestId,
        });
        return NextResponse.json(
          { ok: false, error: "No se pudo cargar el borrador" },
          { status: 500 },
        );
      }
      return NextResponse.json({ ok: true, draft: one ?? null });
    }

    const { data, error } = await supabase
      .from("email_drafts")
      .select(DRAFT_COLUMNS)
      .is("thread_id", null)
      .in("mailbox_address", allowed)
      .order("updated_at", { ascending: false });

    if (error) {
      logRouteError({
        route: "GET /api/email/drafts",
        status: 500,
        errorClass: `Supabase:${error.code}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudieron cargar los borradores" },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, drafts: data ?? [] });
  } catch (e) {
    logRouteError({
      route: "GET /api/email/drafts",
      status: 500,
      errorClass: errorClassOf(e),
      requestId,
    });
    return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
  }
}

async function saveDraft(request: Request) {
  const { actor, denied } = await requireCorreoActor();
  if (denied) return denied;
  const allowed = allowedMailboxesForUser(actor);
  const requestId = requestIdFrom(request);

  if (
    await consumeRateLimit("email:drafts", clientIp(request), {
      windowMs: RATE_WINDOW_MS,
      max: RATE_MAX,
    })
  ) {
    return NextResponse.json(
      { ok: false, error: "Demasiadas solicitudes" },
      { status: 429 },
    );
  }

  try {
    const read = await readCappedJson(request, EMAIL_JSON_MAX_BYTES);
    if (!read.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            read.status === 413
              ? "El cuerpo es demasiado largo"
              : "Datos del correo no válidos",
        },
        { status: read.status },
      );
    }
    const parsed = parseDraftBody(read.value);
    if (!parsed.ok) {
      return NextResponse.json(
        { ok: false, error: parsed.error },
        { status: 400 },
      );
    }

    if (!allowed.includes(parsed.value.mailbox)) {
      return NextResponse.json(
        { ok: false, error: "Buzón no permitido" },
        { status: 403 },
      );
    }

    const supabase = await createSupabaseServerClient();
    if (parsed.value.threadId) {
      const { data: owner } = await supabase
        .from("email_threads")
        .select("mailbox_address")
        .eq("id", parsed.value.threadId)
        .maybeSingle();
      if (!owner || !allowed.includes(String(owner.mailbox_address))) {
        return NextResponse.json(
          { ok: false, error: "Buzón no permitido" },
          { status: 403 },
        );
      }
    }
    const upsertByLead = Boolean(parsed.value.upsertByLead && parsed.value.leadId);
    const row: Record<string, unknown> = {
      to_address: parsed.value.to,
      subject: parsed.value.subject,
      body_text: parsed.value.bodyText,
    };
    if (!upsertByLead) {
      row.mailbox_address = parsed.value.mailbox;
      row.cc_address = parsed.value.cc ?? "";
      row.bcc_address = parsed.value.bcc ?? "";
    }
    if (parsed.value.leadId !== undefined) row.lead_id = parsed.value.leadId;
    if (parsed.value.threadId) {
      row.thread_id = parsed.value.threadId;
      row.reply_mode = parsed.value.replyMode ?? "reply";
    }

    let draftId = parsed.value.id;
    if (!draftId && parsed.value.threadId) {
      const { data: existing } = await supabase
        .from("email_drafts")
        .select("id")
        .eq("thread_id", parsed.value.threadId)
        .in("mailbox_address", allowed)
        .maybeSingle();
      if (existing?.id) draftId = existing.id as string;
    }
    if (!draftId && upsertByLead && parsed.value.leadId) {
      const { data: existingRows } = await supabase
        .from("email_drafts")
        .select("id")
        .eq("lead_id", parsed.value.leadId)
        .is("thread_id", null)
        .in("mailbox_address", allowed)
        .order("updated_at", { ascending: false })
        .limit(1);
      if (existingRows?.[0]?.id) draftId = existingRows[0].id as string;
    }
    if (!draftId) {
      // Alta: rellenar campos que el upsert-por-lead no toca al actualizar.
      row.mailbox_address = parsed.value.mailbox;
      if (row.cc_address === undefined) row.cc_address = parsed.value.cc ?? "";
      if (row.bcc_address === undefined) row.bcc_address = parsed.value.bcc ?? "";
      if (row.lead_id === undefined) row.lead_id = null;
    }

    if (draftId) {
      const { data, error } = await supabase
        .from("email_drafts")
        .update(row)
        .eq("id", draftId)
        .in("mailbox_address", allowed)
        .select(
          DRAFT_COLUMNS,
        )
        .single();

      if (error || !data) {
        logRouteError({
          route: "POST /api/email/drafts",
          status: error?.code === "PGRST116" ? 404 : 500,
          errorClass: `Supabase:${error?.code ?? "update"}`,
          requestId,
        });
        return NextResponse.json(
          { ok: false, error: "No se pudo actualizar el borrador" },
          { status: error?.code === "PGRST116" ? 404 : 500 },
        );
      }
      return NextResponse.json({ ok: true, draft: data });
    }

    const { data, error } = await supabase
      .from("email_drafts")
      .insert(row)
      .select(
        DRAFT_COLUMNS,
      )
      .single();

    if (error || !data) {
      logRouteError({
        route: "POST /api/email/drafts",
        status: 500,
        errorClass: `Supabase:${error?.code ?? "insert"}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudo guardar el borrador" },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, draft: data }, { status: 201 });
  } catch (e) {
    logRouteError({
      route: "POST /api/email/drafts",
      status: 500,
      errorClass: errorClassOf(e),
      requestId,
    });
    return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
  }
}

export const GET = withJsonErrors("GET /api/email/drafts", listDrafts);
export const POST = withJsonErrors("POST /api/email/drafts", saveDraft);
