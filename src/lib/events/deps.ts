import "server-only";

import { isAuthDisabled } from "@/lib/auth";
import { logAudit, type AuditActor } from "@/lib/audit/log-audit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EventDeps } from "./event-service";
import { sendApprovalConfirmation, sendEventEmail } from "./booking-confirmation";
import { SupabaseEventStore } from "./supabase-event-store";

/**
 * Dependencias del servicio de eventos con la sesión de la petición (RLS).
 * Con AUTH_DISABLED (solo dev local) se usa service role, igual que el
 * repositorio de leads. El actor de auditoría sale siempre de la sesión.
 */
export async function getEventDeps(actor: AuditActor): Promise<EventDeps> {
  const session = isAuthDisabled()
    ? createSupabaseAdminClient()
    : await createSupabaseServerClient();
  return {
    store: new SupabaseEventStore(session, createSupabaseAdminClient),
    confirmApproval: (input) => sendApprovalConfirmation(createSupabaseAdminClient, input),
    notifyClient: (kind, input) => sendEventEmail(createSupabaseAdminClient, kind, input),
    audit: (entry) =>
      logAudit({
        actor,
        action: entry.action,
        entity: "event",
        entityId: entry.entityId,
        leadId: entry.leadId,
        diff: entry.diff,
      }),
  };
}
