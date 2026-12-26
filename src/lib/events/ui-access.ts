import type { AppRole } from "@/lib/auth";

/** Roles que ven la entrada «Calendario». Dev (propuesto) y visitantes quedan fuera. */
export function canViewCalendar(role: AppRole | null): boolean {
  return role === "Admin" || role === "Seller" || role === "Viewer";
}

/** Admin y Seller pueden crear citas; Viewer solo consulta. */
export function canCreateEvents(role: AppRole | null): boolean {
  return role === "Admin" || role === "Seller";
}

/**
 * Misma regla que la API: Admin siempre; Seller en eventos con lead (la API
 * solo le entrega los de sus leads) y en internas que creó. Los asistentes de
 * una interna no editan.
 */
export function canEditEventInUi(
  role: AppRole | null,
  userId: string | null,
  event: { leadId: string | null; createdBy: string },
): boolean {
  if (role === "Admin") return true;
  if (role !== "Seller") return false;
  return event.leadId !== null || (userId !== null && event.createdBy === userId);
}
