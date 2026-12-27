/**
 * Aviso interno al Admin tras una solicitud de cita web (fail-open).
 * Sin acuse al visitante: la cita queda pendiente de aprobación manual.
 */
import { emailFromClients, emailNotifyTo, emailReplyTo, getResendClient } from "./resend-client";

export interface BookingEmailPayload {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  kind: string;
  format: string;
  duration: number;
  startsAtLabel: string;
  notes?: string;
  leadId: string;
  eventId: string;
}

export function bookingNotifyText(p: BookingEmailPayload): string {
  return [
    "Solicitud de cita desde galladev.com (pendiente de aprobar en GDW)",
    "",
    `Nombre: ${p.name}`,
    `Email: ${p.email}`,
    `Empresa: ${p.company || "(sin empresa)"}`,
    `Teléfono: ${p.phone || "(sin teléfono)"}`,
    `Tipo: ${p.kind} · Formato: ${p.format} · ${p.duration} min`,
    `Cuándo: ${p.startsAtLabel} (Europe/Madrid)`,
    p.notes ? `Notas: ${p.notes}` : null,
    "",
    `Lead id: ${p.leadId}`,
    `Cita id: ${p.eventId}`,
  ]
    .filter((x): x is string => x !== null)
    .join("\n");
}

export async function sendBookingNotification(
  payload: BookingEmailPayload,
): Promise<{ sent: boolean; skippedReason?: string }> {
  const client = getResendClient();
  const to = emailNotifyTo();
  if (!client) return { sent: false, skippedReason: "no-api-key" };
  if (!to) return { sent: false, skippedReason: "no-notify-to" };
  const replyTo = emailReplyTo();
  try {
    const { error } = await client.emails.send({
      from: emailFromClients(),
      ...(replyTo ? { replyTo } : {}),
      to,
      subject: "[GallaDev form] nueva solicitud de cita (pendiente)",
      text: bookingNotifyText(payload),
    });
    if (error) {
      console.error("[booking-email] aviso interno falló", error);
      return { sent: false, skippedReason: "send-error" };
    }
    return { sent: true };
  } catch (e) {
    console.error("[booking-email] aviso interno excepción", e);
    return { sent: false, skippedReason: "exception" };
  }
}
