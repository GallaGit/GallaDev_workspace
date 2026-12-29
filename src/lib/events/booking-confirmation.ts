import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isAuthDisabled } from "@/lib/auth";
import { isVisitorRequest } from "@/lib/demo/visitor-request";
import {
  buildConfirmationEmail,
  parseHttpsMeetingUrl,
} from "@/lib/email/booking-confirmation-email";
import { SHARED_MAILBOX, isValidExternalEmail } from "@/lib/email/mailboxes";
import { sendCompose } from "@/lib/email/send-compose";
import type { ApprovalConfirmationInput, ConfirmationOutcome } from "./types";

/**
 * Envía la confirmación al cliente tras pasar una cita de `pending` a
 * `scheduled`. Va por `sendCompose` (mismo camino que /correo): desde
 * hola@galladev.com, hilo guardado y enlazado al lead, y las respuestas
 * entran por el buzón compartido. Nunca lanza: el llamador conserva la
 * aprobación aunque el envío falle.
 */
export async function sendApprovalConfirmation(
  admin: () => SupabaseClient,
  input: ApprovalConfirmationInput,
): Promise<ConfirmationOutcome> {
  try {
    if (input.actor.role !== "Admin" && input.actor.role !== "Seller") {
      return { status: "skipped", reason: "not_allowed" };
    }
    if (isAuthDisabled() || (await isVisitorRequest())) {
      return { status: "skipped", reason: "demo" };
    }
    const { event } = input;
    if (!event.leadId) return { status: "skipped", reason: "no_email" };

    const { data, error } = await admin()
      .from("leads")
      .select("email")
      .eq("id", event.leadId)
      .maybeSingle();
    if (error) return { status: "failed", reason: "lead_lookup" };
    const to = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
    if (!to || !isValidExternalEmail(to)) {
      return { status: "skipped", reason: "no_email" };
    }

    const meetingUrl = parseHttpsMeetingUrl(event.meetingUrl);
    const mail = buildConfirmationEmail({
      eventId: event.id,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      meetingUrl,
      organizerEmail: SHARED_MAILBOX,
    });
    const result = await sendCompose(admin(), {
      mailbox: SHARED_MAILBOX,
      to,
      subject: mail.subject,
      bodyText: mail.text,
      bodyHtml: mail.html,
      trustedHtml: mail.html,
      leadId: event.leadId,
      attachments: [mail.ics],
    });
    if (!result.sent) return { status: "failed", reason: result.reason };
    return { status: "sent" };
  } catch (e) {
    console.error(
      "[booking-confirmation] unexpected:",
      e instanceof Error ? e.name : "error",
    );
    return { status: "failed", reason: "exception" };
  }
}
