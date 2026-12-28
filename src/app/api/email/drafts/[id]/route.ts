import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCorreoActor } from "@/lib/api-auth";
import { allowedMailboxesForUser } from "@/lib/email/mailbox-access";
import { withJsonErrors } from "@/lib/api-handler";
import { logRouteError, errorClassOf, requestIdFrom } from "@/lib/route-log";
import { isUuid } from "@/lib/supabase/lead-lookup";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * DELETE /api/email/drafts/[id] — eliminar borrador (Admin).
 */
async function deleteDraft(request: Request, ctx: Ctx) {
  const { actor, denied } = await requireCorreoActor();
  if (denied) return denied;
  const allowed = allowedMailboxesForUser(actor);
  const requestId = requestIdFrom(request);
  const { id } = await ctx.params;
  if (!isUuid(id)) {
    return NextResponse.json(
      { ok: false, error: "Borrador no encontrado o sin permiso" },
      { status: 404 },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("email_drafts")
      .delete()
      .eq("id", id)
      .in("mailbox_address", allowed)
      .select("id")
      .maybeSingle();

    if (error) {
      logRouteError({
        route: `DELETE /api/email/drafts/${id}`,
        status: 500,
        errorClass: `Supabase:${error.code}`,
        requestId,
      });
      return NextResponse.json(
        { ok: false, error: "No se pudo eliminar el borrador" },
        { status: 500 },
      );
    }

    if (!data) {
      return NextResponse.json(
        { ok: false, error: "Borrador no encontrado o sin permiso" },
        { status: 404 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    logRouteError({
      route: `DELETE /api/email/drafts/${id}`,
      status: 500,
      errorClass: errorClassOf(e),
      requestId,
    });
    return NextResponse.json({ ok: false, error: "Error interno" }, { status: 500 });
  }
}

export const DELETE = withJsonErrors(
  "DELETE /api/email/drafts/[id]",
  deleteDraft,
);
