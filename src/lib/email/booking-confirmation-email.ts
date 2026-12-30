/**
 * Correo de confirmación de cita al cliente (puro, sin servidor).
 * Todo el contenido variable se escapa: HTML con `escapeHtml`, .ics con
 * `escapeIcsText`. No recibe notas internas ni notas de la solicitud.
 */

export type ConfirmationLocale = "es" | "en";

export const ACCENT_COLOR = "#7A1F2B";
export const CONFIRMATION_TIMEZONE = "Europe/Madrid";
const MEETING_URL_MAX = 2000;

export type ClientEmailKind = "ack" | "confirmed" | "rescheduled" | "canceled" | "reminder";

export interface ConfirmationInput {
  eventId: string;
  startsAt: string;
  endsAt: string;
  /** Solo https ya validado; null = sin enlace (p. ej. llamada telefónica). */
  meetingUrl: string | null;
  locale?: ConfirmationLocale;
  /** Remitente/organizador del .ics. */
  organizerEmail: string;
  /** Instante de generación; inyectable para tests. */
  now?: Date;
  /** SEQUENCE del .ics (0 al confirmar; mayor en reprogramar/cancelar). */
  sequence?: number;
  /** METHOD del .ics (PUBLISH por defecto; CANCEL al cancelar). */
  method?: "PUBLISH" | "CANCEL";
}

export interface IcsAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface ClientEmail {
  subject: string;
  text: string;
  html: string;
  /** null en acuse y recordatorio (sin .ics). */
  ics: IcsAttachment | null;
}

export type ConfirmationEmail = ClientEmail & { ics: IcsAttachment };

/** https obligatorio, sin credenciales ni espacios; devuelve la URL normalizada. */
export function parseHttpsMeetingUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MEETING_URL_MAX || /[\s\u0000-\u001f\u007f]/.test(value)) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** RFC 5545 §3.3.11: TEXT escapa \ ; , y saltos de línea; fuera controles. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Pliega a 75 octetos (RFC 5545 §3.1) sin partir caracteres UTF-8. */
export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
      limit = 74;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function icsUtc(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

interface Copy {
  summary: string;
  greeting: string;
  whenLabel: string;
  tz: string;
  linkIntro: string;
  button: string;
  addTitle: string;
  addGoogle: string;
  addOutlook: string;
  attached: string;
  reschedule: string;
  closing: string;
  icsFile: string;
  locale: string;
  subjects: Record<ClientEmailKind, (when: string) => string>;
  intro: Record<ClientEmailKind, string>;
  whenLabels: Record<ClientEmailKind, string>;
  extra: Partial<Record<ClientEmailKind, string>>;
}

const COPY: Record<ConfirmationLocale, Copy> = {
  es: {
    summary: "Reunión con GallaDev",
    greeting: "Hola,",
    whenLabel: "Fecha y hora",
    tz: "hora de Madrid",
    linkIntro: "Enlace a la videollamada:",
    button: "Unirse a la videollamada",
    addTitle: "Añadir a tu calendario:",
    addGoogle: "Añadir a Google Calendar",
    addOutlook: "Añadir a Outlook",
    attached:
      "¿Usas Apple Calendar u otra aplicación de calendario? Abre el archivo .ics adjunto.",
    reschedule:
      "Si necesitas cambiar la fecha o la hora, responde a este correo y lo vemos.",
    closing: "Un saludo,",
    icsFile: "cita-galladev.ics",
    locale: "es-ES",
    subjects: {
      ack: () => "Hemos recibido tu solicitud de cita con GallaDev",
      confirmed: (w) => `Tu cita con GallaDev está confirmada: ${w}`,
      rescheduled: (w) => `Tu cita con GallaDev ha cambiado: ${w}`,
      canceled: () => "Tu cita con GallaDev ha sido cancelada",
      reminder: (w) => `Recordatorio de tu cita con GallaDev: ${w}`,
    },
    intro: {
      ack: "Hemos recibido tu solicitud de cita. Está pendiente de confirmación.",
      confirmed: "Tu cita con GallaDev está confirmada.",
      rescheduled: "Hemos cambiado la fecha o la hora de tu cita con GallaDev.",
      canceled: "Lamentamos informarte de que tu cita con GallaDev ha sido cancelada.",
      reminder: "Te recordamos tu próxima cita con GallaDev.",
    },
    whenLabels: {
      ack: "Fecha y hora solicitadas",
      confirmed: "Fecha y hora",
      rescheduled: "Nueva fecha y hora",
      canceled: "Cita cancelada",
      reminder: "Fecha y hora",
    },
    extra: {
      ack: "Cuando la confirmemos te enviaremos el enlace de la videollamada. Si necesitas cambiar algo, responde a este correo.",
      canceled: "Si quieres reprogramarla, responde a este correo y lo vemos.",
    },
  },
  en: {
    summary: "Meeting with GallaDev",
    greeting: "Hello,",
    whenLabel: "Date and time",
    tz: "Madrid time",
    linkIntro: "Video call link:",
    button: "Join the video call",
    addTitle: "Add to your calendar:",
    addGoogle: "Add to Google Calendar",
    addOutlook: "Add to Outlook",
    attached:
      "Using Apple Calendar or another calendar app? Open the attached .ics file.",
    reschedule:
      "If you need to reschedule, just reply to this email and we will sort it out.",
    closing: "Kind regards,",
    icsFile: "galladev-meeting.ics",
    locale: "en-GB",
    subjects: {
      ack: () => "We have received your meeting request with GallaDev",
      confirmed: (w) => `Your meeting with GallaDev is confirmed: ${w}`,
      rescheduled: (w) => `Your meeting with GallaDev has changed: ${w}`,
      canceled: () => "Your meeting with GallaDev has been canceled",
      reminder: (w) => `Reminder of your meeting with GallaDev: ${w}`,
    },
    intro: {
      ack: "We have received your meeting request. It is pending confirmation.",
      confirmed: "Your meeting with GallaDev is confirmed.",
      rescheduled: "The date or time of your meeting with GallaDev has changed.",
      canceled: "We are sorry to let you know that your meeting with GallaDev has been canceled.",
      reminder: "This is a reminder of your upcoming meeting with GallaDev.",
    },
    whenLabels: {
      ack: "Requested date and time",
      confirmed: "Date and time",
      rescheduled: "New date and time",
      canceled: "Canceled meeting",
      reminder: "Date and time",
    },
    extra: {
      ack: "Once we confirm it, we will send you the video call link. If you need to change anything, just reply to this email.",
      canceled: "If you would like to reschedule, just reply to this email and we will sort it out.",
    },
  },
};

/** Fecha y hora en Europe/Madrid, p. ej. «miércoles, 30 de diciembre de 2026, 10:00–10:30». */
export function formatWhen(
  startsAt: string,
  endsAt: string,
  locale: ConfirmationLocale,
): string {
  const loc = COPY[locale].locale;
  const day = new Intl.DateTimeFormat(loc, {
    timeZone: CONFIRMATION_TIMEZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(startsAt));
  const time = new Intl.DateTimeFormat(loc, {
    timeZone: CONFIRMATION_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${day}, ${time.format(new Date(startsAt))}–${time.format(new Date(endsAt))}`;
}

const enc = encodeURIComponent;

function compactUtc(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Enlaces «añadir al calendario» que abren el evento ya rellenado en el navegador. */
export function buildCalendarLinks(input: ConfirmationInput): {
  google: string;
  outlook: string;
} {
  const copy = COPY[input.locale ?? "es"];
  const url = input.meetingUrl ? parseHttpsMeetingUrl(input.meetingUrl) : null;
  const details = url ? `${copy.linkIntro} ${url}` : "";

  const google = [
    "action=TEMPLATE",
    `text=${enc(copy.summary)}`,
    `dates=${compactUtc(input.startsAt)}/${compactUtc(input.endsAt)}`,
    ...(url ? [`details=${enc(details)}`, `location=${enc(url)}`] : []),
  ].join("&");

  const outlook = [
    "path=%2Fcalendar%2Faction%2Fcompose",
    "rootPath=%2Fcalendar%2Fview%2FMonth",
    `subject=${enc(copy.summary)}`,
    `startdt=${enc(new Date(input.startsAt).toISOString())}`,
    `enddt=${enc(new Date(input.endsAt).toISOString())}`,
    ...(url ? [`body=${enc(details)}`, `location=${enc(url)}`] : []),
  ].join("&");

  return {
    google: `https://calendar.google.com/calendar/render?${google}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${outlook}`,
  };
}

export function buildIcs(input: ConfirmationInput): string {
  const copy = COPY[input.locale ?? "es"];
  const url = input.meetingUrl ? parseHttpsMeetingUrl(input.meetingUrl) : null;
  const method = input.method ?? "PUBLISH";
  const cancel = method === "CANCEL";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//GallaDev//GDW Booking//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${input.eventId}@galladev.com`,
    `DTSTAMP:${icsUtc((input.now ?? new Date()).toISOString())}`,
    `DTSTART:${icsUtc(input.startsAt)}`,
    `DTEND:${icsUtc(input.endsAt)}`,
    `SEQUENCE:${Math.max(0, Math.floor(input.sequence ?? 0))}`,
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${escapeIcsText(copy.summary)}`,
    `ORGANIZER;CN=GallaDev:mailto:${input.organizerEmail}`,
  ];
  if (url && !cancel) {
    lines.push(
      `DESCRIPTION:${escapeIcsText(`${copy.linkIntro} ${url}`)}`,
      `LOCATION:${escapeIcsText(url)}`,
      `URL:${url.replace(/[\r\n]/g, "")}`,
    );
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/** SEQUENCE creciente para reprogramar/cancelar (minutos desde epoch; > 0 de la confirmación). */
export function icsSequenceFor(now: Date = new Date()): number {
  return Math.floor(now.getTime() / 60_000);
}

export function buildClientEmail(kind: ClientEmailKind, input: ConfirmationInput): ClientEmail {
  const locale = input.locale ?? "es";
  const copy = COPY[locale];
  const url = input.meetingUrl ? parseHttpsMeetingUrl(input.meetingUrl) : null;
  const showVideo = url !== null && (kind === "confirmed" || kind === "rescheduled" || kind === "reminder");
  const showCalendar = kind === "confirmed" || kind === "rescheduled" || kind === "reminder";
  const hasIcs = kind === "confirmed" || kind === "rescheduled" || kind === "canceled";
  const links = buildCalendarLinks(input);
  const when = formatWhen(input.startsAt, input.endsAt, locale);
  const whenLine = `${when} (${copy.tz})`;
  const subjectWhen = new Intl.DateTimeFormat(copy.locale, {
    timeZone: CONFIRMATION_TIMEZONE,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(input.startsAt));
  const whenLabel = copy.whenLabels[kind];
  const tail =
    kind === "ack" || kind === "canceled" ? (copy.extra[kind] ?? "") : copy.reschedule;

  const text = [
    copy.greeting,
    "",
    copy.intro[kind],
    `${whenLabel}: ${whenLine}`,
    ...(showVideo ? ["", `${copy.linkIntro} ${url}`] : []),
    ...(showCalendar
      ? [
          "",
          copy.addTitle,
          `- ${copy.addGoogle}: ${links.google}`,
          `- ${copy.addOutlook}: ${links.outlook}`,
          ...(hasIcs ? [copy.attached] : []),
        ]
      : []),
    "",
    tail,
    "",
    copy.closing,
    "GallaDev",
  ].join("\n");

  const safeUrl = url ? escapeHtml(url) : null;
  const html = `<!doctype html>
<html lang="${locale}"><body style="margin:0;padding:0;background:#f5f5f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:8px;border-top:4px solid ${ACCENT_COLOR};font-family:Arial,Helvetica,sans-serif;color:#222222;">
<tr><td style="padding:28px 28px 8px 28px;font-size:18px;font-weight:bold;color:${ACCENT_COLOR};">GallaDev</td></tr>
<tr><td style="padding:8px 28px;font-size:15px;line-height:1.5;">
<p style="margin:0 0 12px 0;">${escapeHtml(copy.greeting)}</p>
<p style="margin:0 0 12px 0;">${escapeHtml(copy.intro[kind])}</p>
<p style="margin:0 0 12px 0;"><strong>${escapeHtml(whenLabel)}:</strong><br>${escapeHtml(whenLine)}</p>${
    showVideo && safeUrl
      ? `
<p style="margin:20px 0;"><a href="${safeUrl}" style="display:inline-block;background:${ACCENT_COLOR};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;">${escapeHtml(copy.button)}</a></p>
<p style="margin:0 0 12px 0;font-size:13px;color:#555555;">${escapeHtml(copy.linkIntro)} <a href="${safeUrl}" style="color:${ACCENT_COLOR};">${safeUrl}</a></p>`
      : ""
  }${
    showCalendar
      ? `
<p style="margin:16px 0 6px 0;font-size:13px;color:#555555;">${escapeHtml(copy.addTitle)}</p>
<p style="margin:0 0 12px 0;font-size:13px;"><a href="${escapeHtml(links.google)}" style="color:${ACCENT_COLOR};text-decoration:underline;">${escapeHtml(copy.addGoogle)}</a> &nbsp;·&nbsp; <a href="${escapeHtml(links.outlook)}" style="color:${ACCENT_COLOR};text-decoration:underline;">${escapeHtml(copy.addOutlook)}</a></p>${
          hasIcs
            ? `
<p style="margin:0 0 12px 0;font-size:12px;color:#777777;">${escapeHtml(copy.attached)}</p>`
            : ""
        }`
      : ""
  }
<p style="margin:12px 0;">${escapeHtml(tail)}</p>
<p style="margin:16px 0 0 0;">${escapeHtml(copy.closing)}<br>GallaDev</p>
</td></tr>
<tr><td style="padding:16px 28px 24px 28px;font-size:12px;color:#888888;">galladev.com</td></tr>
</table></td></tr></table>
</body></html>`;

  const icsInput: ConfirmationInput =
    kind === "canceled"
      ? { ...input, method: "CANCEL", sequence: input.sequence ?? icsSequenceFor(input.now) }
      : input;
  return {
    subject: copy.subjects[kind](subjectWhen),
    text,
    html,
    ics: hasIcs
      ? {
          filename: copy.icsFile,
          contentType: `text/calendar; charset=utf-8; method=${icsInput.method ?? "PUBLISH"}`,
          content: Buffer.from(buildIcs(icsInput), "utf8"),
        }
      : null,
  };
}

export function buildConfirmationEmail(input: ConfirmationInput): ConfirmationEmail {
  return buildClientEmail("confirmed", input) as ConfirmationEmail;
}
