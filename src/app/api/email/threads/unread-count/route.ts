import { NextResponse } from "next/server";
import { requireCorreoActor } from "@/lib/api-auth";
import { allowedMailboxesForUser } from "@/lib/email/mailbox-access";
import { withJsonErrors } from "@/lib/api-handler";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logRouteError, errorClassOf, requestIdFrom } from "@/lib/route-log";
import { THREAD_VIEWS, type ThreadView, type UnreadCounts } from "@/lib/email/thread-state";
import {
  applyThreadViewFilter,
  threadCountSelect,
} from "@/lib/email/thread-view-query";

export const dynamic = "force-dynamic";

/**
 * GET /api/email/threads/unread-count — hilos no leídos por vista.
 *
 * Auth: requireCorreoAccess y RLS. Solo cuenta (HEAD), no devuelve filas.
 * Query: mailbox (opcional, allowlist).
 * Respuesta: { ok, counts: { inbox, sent, archived, trash, spam: 0 } }
 */
async function unreadCount(request: Request) {
  const { actor, denied } = await requireCorreoActor();
  if (denied) return denied;
  const allowed = allowedMailboxesForUser(actor);
  const requestId = requestIdFrom(request);

  try {
    const supabase = await createSupabaseServerClient();
    const url = new URL(request.url);
    const rawMailbox = (url.searchParams.get("mailbox") ?? "").trim().toLowerCase();
    const mailboxParam = rawMailbox === "all" ? "" : rawMailbox;
    if (mailboxParam && !allowed.includes(mailboxParam)) {
      return NextResponse.json(
        { ok: false, error: "Buzón no permitido" },
        { status: 403 },
      );
    }

    const countFor = async (view: ThreadView) => {
      let query = supabase
        .from("email_threads")
        .select(threadCountSelect(view), { count: "exact", head: true })
        .eq("is_read", false);
      query = applyThreadViewFilter(query, view);
      query = query.in("mailbox_address", mailboxParam ? [mailboxParam] : allowed);
      const { count, error } = await query;
      if (error) throw new Error(`Supabase:${error.code}`);
      return count ?? 0;
    };

    // Spam no cuenta en los contadores: no se consulta.
    const values = await Promise.all(
      THREAD_VIEWS.map((view) => (view === "spam" ? 0 : countFor(view))),
    );
    const counts = Object.fromEntries(
      THREAD_VIEWS.map((view, i) => [view, values[i]]),
    ) as UnreadCounts;

    return NextResponse.json({ ok: true, counts });
  } catch (e) {
    logRouteError({
      route: "GET /api/email/threads/unread-count",
      status: 500,
      errorClass: errorClassOf(e),
      requestId,
    });
    return NextResponse.json(
      { ok: false, error: "No se pudieron contar los no leídos" },
      { status: 500 },
    );
  }
}

export const GET = withJsonErrors("GET /api/email/threads/unread-count", unreadCount);
