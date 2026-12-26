import "server-only";

import type { SessionUser } from "@/lib/auth";
import { getEventDeps } from "./deps";
import { removeStaleAttendeesForLead } from "./event-service";

/**
 * Tras cambiar el responsable de un lead, quita de sus eventos a los
 * asistentes sin acceso (todo salvo Admins y el nuevo responsable). No rompe
 * la reasignación si falla: se registra en log.
 */
export async function cleanupEventAttendeesAfterReassign(
  actor: SessionUser,
  leadId: string,
  newResponsibleId: string | null,
): Promise<void> {
  try {
    const deps = await getEventDeps(actor);
    await removeStaleAttendeesForLead(deps, leadId, newResponsibleId);
  } catch (e) {
    console.error(
      "[events] attendee cleanup failed:",
      e instanceof Error ? e.message : String(e),
    );
  }
}
