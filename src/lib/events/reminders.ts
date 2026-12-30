import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendClientEmail } from "./booking-confirmation";
import type { ConfirmationOutcome } from "./types";

const HOUR_MS = 3_600_000;
/** No se recuerda una cita que empieza en menos de esto: ya no aporta. */
export const REMINDER_MIN_LEAD_MS = HOUR_MS;
export const REMINDER_DEFAULT_WINDOW_HOURS = 24;
export const REMINDER_MAX_WINDOW_HOURS = 72;
const MAX_PER_RUN = 100;

export interface ReminderRunResult {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
}

export function parseWindowHours(raw: string | null): number {
  const n = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(n)) return REMINDER_DEFAULT_WINDOW_HOURS;
  return Math.min(REMINDER_MAX_WINDOW_HOURS, Math.max(REMINDER_DEFAULT_WINDOW_HOURS, Math.floor(n)));
}

/**
 * Envía el recordatorio a las citas web programadas que empiezan dentro de
 * (ahora + 1 h, ahora + ventana]. Idempotente: cada cita se «reclama» con un
 * UPDATE condicional sobre `reminder_sent_at IS NULL`, así que dos ejecuciones
 * simultáneas o repetidas nunca envían dos veces. Si el envío falla (o es demo)
 * se libera la reclamación para reintentar en la siguiente ejecución.
 */
export async function runReminders(
  admin: () => SupabaseClient,
  opts: { now?: Date; windowHours?: number } = {},
): Promise<ReminderRunResult> {
  const now = opts.now ?? new Date();
  const windowHours = opts.windowHours ?? REMINDER_DEFAULT_WINDOW_HOURS;
  const from = new Date(now.getTime() + REMINDER_MIN_LEAD_MS).toISOString();
  const to = new Date(now.getTime() + windowHours * HOUR_MS).toISOString();
  const sb = admin();

  const { data, error } = await sb
    .from("events")
    .select("id,lead_id,starts_at,ends_at,meeting_url,locale")
    .eq("status", "scheduled")
    .eq("source", "landing")
    .not("lead_id", "is", null)
    .is("reminder_sent_at", null)
    .gt("starts_at", from)
    .lte("starts_at", to)
    .order("starts_at", { ascending: true })
    .limit(MAX_PER_RUN);
  if (error) throw new Error(`reminders select: ${error.message}`);

  const result: ReminderRunResult = { considered: 0, sent: 0, skipped: 0, failed: 0 };
  for (const row of data ?? []) {
    result.considered++;
    const claimed = await sb
      .from("events")
      .update({ reminder_sent_at: now.toISOString() })
      .eq("id", row.id)
      .eq("status", "scheduled")
      .is("reminder_sent_at", null)
      .select("id");
    if (claimed.error || (claimed.data ?? []).length === 0) {
      result.skipped++;
      continue;
    }

    let outcome: ConfirmationOutcome;
    try {
      outcome = await sendClientEmail(admin, "reminder", {
        eventId: String(row.id),
        leadId: row.lead_id ? String(row.lead_id) : null,
        startsAt: String(row.starts_at),
        endsAt: String(row.ends_at),
        meetingUrl: row.meeting_url ? String(row.meeting_url) : null,
        locale: row.locale === "en" ? "en" : "es",
      });
    } catch {
      outcome = { status: "failed", reason: "exception" };
    }

    if (outcome.status === "sent") {
      result.sent++;
    } else if (outcome.status === "skipped" && outcome.reason === "no_email") {
      result.skipped++;
    } else {
      // Fallo o demo: se libera para reintentar en la próxima ejecución.
      await sb
        .from("events")
        .update({ reminder_sent_at: null })
        .eq("id", row.id)
        .eq("reminder_sent_at", now.toISOString());
      if (outcome.status === "failed") result.failed++;
      else result.skipped++;
    }
  }
  return result;
}
