/**
 * Aviso interno al Admin tras una solicitud de cita web (fail-open).
 * HTML limpio con respaldo en texto plano. Sin IDs internos: el botón abre la
 * cita en GDW. Todo el contenido del visitante se escapa.
 */
import { escapeHtml, formatWhen, ACCENT_COLOR } from "./booking-confirmation-email";
import { emailFromClients, emailNotifyTo, emailReplyTo, getResendClient } from "./resend-client";

export const GDW_BASE_URL = "https://workspace.galladev.com";

export interface BookingEmailPayload {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  kind: string;
  format: string;
  duration: number;
  /** ISO UTC de inicio. */
  startsAt: string;
  endsAt: string;
  notes?: string;
  eventId: string;
  /** Fecha civil (YYYY-MM-DD, Madrid) para abrir el calendario en ese día. */
  madridDate: string;
  locale?: "es" | "en";
}

const KIND_LABELS: Record<string, string> = {
  call: "Llamada",
  follow_up: "Seguimiento",
  other: "Otro",
};
const FORMAT_LABELS: Record<string, string> = {
  video: "Videollamada",
  audio: "Llamada de audio",
  other: "Otro",
};

/** Enlace profundo a la cita en GDW (abre su ficha en el calendario de ese día). */
export function bookingDeepLink(p: Pick<BookingEmailPayload, "eventId" | "madridDate">): string {
  return `${GDW_BASE_URL}/calendario?event=${encodeURIComponent(p.eventId)}&date=${encodeURIComponent(p.madridDate)}`;
}

function rows(p: BookingEmailPayload): Array<[string, string]> {
  return [
    ["Nombre", p.name],
    ["Email", p.email],
    ["Empresa", p.company || "(sin empresa)"],
    ["Teléfono", p.phone || "(sin teléfono)"],
    ["Tipo", KIND_LABELS[p.kind] ?? p.kind],
    ["Formato", FORMAT_LABELS[p.format] ?? p.format],
    ["Duración", `${p.duration} min`],
    ["Cuándo", `${formatWhen(p.startsAt, p.endsAt, "es")} (hora de Madrid)`],
    ...(p.notes ? ([["Notas", p.notes]] as Array<[string, string]>) : []),
    ...(p.locale === "en" ? ([["Idioma de los correos", "Inglés"]] as Array<[string, string]>) : []),
  ];
}

export function bookingNotifyText(p: BookingEmailPayload): string {
  return [
    "Nueva solicitud de cita desde galladev.com (pendiente de aprobar en GDW)",
    "",
    ...rows(p).map(([k, v]) => `${k}: ${v}`),
    "",
    `Abrir en GDW: ${bookingDeepLink(p)}`,
  ].join("\n");
}

export function bookingNotifyHtml(p: BookingEmailPayload): string {
  const body = rows(p)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#777777;font-size:13px;vertical-align:top;white-space:nowrap;">${escapeHtml(k)}</td><td style="padding:6px 0;font-size:14px;color:#222222;white-space:pre-wrap;">${escapeHtml(v)}</td></tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="es"><body style="margin:0;padding:0;background:#f5f5f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:8px;border-top:4px solid ${ACCENT_COLOR};font-family:Arial,Helvetica,sans-serif;">
<tr><td style="padding:24px 28px 4px 28px;font-size:18px;font-weight:bold;color:${ACCENT_COLOR};">Nueva solicitud de cita</td></tr>
<tr><td style="padding:0 28px 12px 28px;font-size:13px;color:#555555;">Desde galladev.com · pendiente de aprobar en GDW</td></tr>
<tr><td style="padding:8px 28px;"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">
${body}
</table></td></tr>
<tr><td style="padding:16px 28px 28px 28px;"><a href="${escapeHtml(bookingDeepLink(p))}" style="display:inline-block;background:${ACCENT_COLOR};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;font-size:14px;">Abrir en GDW</a></td></tr>
</table></td></tr></table>
</body></html>`;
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
      html: bookingNotifyHtml(payload),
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
