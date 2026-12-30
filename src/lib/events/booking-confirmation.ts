import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isAuthDisabled } from "@/lib/auth";
import { isVisitorRequest } from "@/lib/demo/visitor-request";
import {
  buildClientEmail,
  parseHttpsMeetingUrl,
  type ClientEmailKind,
  type ConfirmationLocale,
} from "@/lib/email/booking-confirmation-email";
import { SHARED_MAILBOX, isValidExternalEmail } from "@/lib/email/mailboxes";
import { sendCompose } from "@/lib/email/send-compose";
import type { ApprovalConfirmationInput, ConfirmationOutcome } from "./types";

export interface ClientEmailContext {
  eventId: string;
  leadId: string | null;
  startsAt: string;
  endsAt: string;
  meetingUrl: string | null;
  locale: ConfirmationLocale;
  /** Destinatario ya conocido (acuse en la ingesta); si falta se lee del lead. */
  to?: string;
}

/**
 * Único camino de los correos al cliente (acuse, confirmación, reprogramación,
 * cancelación y recordatorio): desde hola@galladev.com por `sendCompose`, hilo
 * guardado y ligado al lead; las respuestas entran por el buzón compartido.
 * Nunca lanza: el llamador conserva su operación aunque el envío falle.
 * No envía con demo/visitante ni con AUTH_DISABLED.
 */
export async function sendClientEmail(
  admin: () => SupabaseClient,
  kind: ClientEmailKind,
  ctx: ClientEmailContext,
): Promise<ConfirmationOutcome> {
  try {
    if (isAuthDisabled() || (await isVisitorRequest())) {
      return { status: "skipped", reason: "demo" };
    }
    if (!ctx.leadId) return { status: "skipped", reason: "no_email" };

    let to = ctx.to?.trim().toLowerCase() ?? "";
    if (!to) {
      const { data, error } = await admin()
        .from("leads")
        .select("email")
        .eq("id", ctx.leadId)
        .maybeSingle();
      if (error) return { status: "failed", reason: "lead_lookup" };
      to = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
    }
    if (!to || !isValidExternalEmail(to)) {
      return { status: "skipped", reason: "no_email" };
    }

    const mail = buildClientEmail(kind, {
      eventId: ctx.eventId,
      startsAt: ctx.startsAt,
      endsAt: ctx.endsAt,
      meetingUrl: parseHttpsMeetingUrl(ctx.meetingUrl),
      locale: ctx.locale,
      organizerEmail: SHARED_MAILBOX,
    });
    const result = await sendCompose(admin(), {
      mailbox: SHARED_MAILBOX,
      to,
      subject: mail.subject,
      bodyText: mail.text,
      bodyHtml: mail.html,
      trustedHtml: mail.html,
      leadId: ctx.leadId,
      ...(mail.ics ? { attachments: [mail.ics] } : {}),
    });
    if (!result.sent) return { status: "failed", reason: result.reason };
    return { status: "sent" };
  } catch (e) {
    console.error("[client-email] unexpected:", e instanceof Error ? e.name : "error");
    return { status: "failed", reason: "exception" };
  }
}

/** Confirmación al aprobar una cita pendiente (solo Admin/Seller). */
export async function sendApprovalConfirmation(
  admin: () => SupabaseClient,
  input: ApprovalConfirmationInput,
): Promise<ConfirmationOutcome> {
  return sendEventEmail(admin, "confirmed", input);
}

/** Correo al cliente por un cambio hecho por un usuario (confirmación, reprogramar, cancelar). */
export async function sendEventEmail(
  admin: () => SupabaseClient,
  kind: ClientEmailKind,
  input: ApprovalConfirmationInput,
): Promise<ConfirmationOutcome> {
  if (input.actor.role !== "Admin" && input.actor.role !== "Seller") {
    return { status: "skipped", reason: "not_allowed" };
  }
  const { event } = input;
  return sendClientEmail(admin, kind, {
    eventId: event.id,
    leadId: event.leadId,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    meetingUrl: event.meetingUrl,
    locale: event.locale,
  });
}
