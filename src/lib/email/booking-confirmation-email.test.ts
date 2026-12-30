import { describe, expect, it } from "vitest";
import {
  buildCalendarLinks,
  buildClientEmail,
  buildConfirmationEmail,
  buildIcs,
  escapeHtml,
  escapeIcsText,
  foldIcsLine,
  parseHttpsMeetingUrl,
} from "./booking-confirmation-email";

const base = {
  eventId: "eeeeeeee-0000-4000-8000-000000000001",
  startsAt: "2026-12-30T09:00:00.000Z",
  endsAt: "2026-12-30T09:30:00.000Z",
  organizerEmail: "hola@galladev.com",
  now: new Date("2026-12-29T10:00:00Z"),
};

describe("parseHttpsMeetingUrl", () => {
  it("acepta https y rechaza el resto", () => {
    expect(parseHttpsMeetingUrl("https://whereby.com/sala")).toBe("https://whereby.com/sala");
    expect(parseHttpsMeetingUrl("  https://meet.example.com/a  ")).toBe("https://meet.example.com/a");
    for (const bad of [
      "http://x.com",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://user:pw@x.com",
      "https://x.com/a b",
      "https://x.com/\r\nBcc: a@b.c",
      "",
      "nope",
      null,
      undefined,
      `https://x.com/${"a".repeat(2000)}`,
    ]) {
      expect(parseHttpsMeetingUrl(bad)).toBeNull();
    }
  });
});

describe("escapes", () => {
  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  });
  it("escapeIcsText", () => {
    expect(escapeIcsText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });
  it("foldIcsLine pliega a 75 octetos sin partir UTF-8", () => {
    const folded = foldIcsLine(`SUMMARY:${"ñ".repeat(100)}`);
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${"ñ".repeat(100)}`);
  });
});

describe("buildIcs", () => {
  const ics = buildIcs({ ...base, meetingUrl: "https://whereby.com/sala-ociel" });
  it("cumple la estructura RFC 5545", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    const lines = ics.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines).toContain("UID:eeeeeeee-0000-4000-8000-000000000001@galladev.com");
    expect(lines).toContain("DTSTAMP:20261229T100000Z");
    expect(lines).toContain("DTSTART:20261230T090000Z");
    expect(lines).toContain("DTEND:20261230T093000Z");
    expect(lines).toContain("END:VEVENT");
    expect(lines.filter(Boolean).at(-1)).toBe("END:VCALENDAR");
    expect(ics).toContain("https://whereby.com/sala-ociel");
  });
  it("UID estable entre llamadas y sin enlace no añade URL", () => {
    const a = buildIcs({ ...base, meetingUrl: null, now: new Date("2027-01-01T00:00:00Z") });
    expect(a).toContain("UID:eeeeeeee-0000-4000-8000-000000000001@galladev.com");
    expect(a).not.toContain("LOCATION");
    expect(a).not.toContain("URL:");
  });
});

describe("buildConfirmationEmail", () => {
  it("español por defecto, hora de Madrid, botón, reply y .ics", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: "https://whereby.com/sala" });
    expect(m.subject).toContain("confirmada");
    expect(m.text).toContain("10:00–10:30");
    expect(m.text).toContain("hora de Madrid");
    expect(m.text).toContain("https://whereby.com/sala");
    expect(m.text).toContain("responde a este correo");
    expect(m.html).toContain("Unirse a la videollamada");
    expect(m.html).toContain('href="https://whereby.com/sala"');
    expect(m.html).toContain("#7A1F2B");
    expect(m.ics.filename).toBe("cita-galladev.ics");
    expect(m.ics.contentType).toContain("text/calendar");
    expect(m.ics.content.toString()).toContain("BEGIN:VCALENDAR");
  });
  it("inglés", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: "https://whereby.com/sala", locale: "en" });
    expect(m.subject).toContain("confirmed");
    expect(m.text).toContain("reply to this email");
    expect(m.html).toContain("Join the video call");
    expect(m.html).toContain('lang="en"');
  });
  it("sin enlace no hay botón ni link", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: null });
    expect(m.html).not.toContain("Unirse");
    expect(m.html).not.toContain("whereby");
    expect(m.text).not.toContain("Enlace a la videollamada");
    expect(m.html).toContain("Añadir a Google Calendar");
  });
  it("escapa el enlace en HTML y descarta URLs no https", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: 'https://x.com/a"onmouseover="alert(1)' });
    expect(m.html).not.toContain('"onmouseover');
    const bad = buildConfirmationEmail({ ...base, meetingUrl: "javascript:alert(1)" });
    expect(bad.html).not.toContain("javascript:");
    expect(bad.ics.content.toString()).not.toContain("javascript:");
  });
});

describe("enlaces de calendario", () => {
  const link = "https://whereby.com/sala?x=1&y=a%20b";
  const links = buildCalendarLinks({ ...base, meetingUrl: link });

  it("Google: TEMPLATE con título, fechas UTC, detalles y ubicación codificados", () => {
    const u = new URL(links.google);
    expect(u.origin + u.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(u.searchParams.get("action")).toBe("TEMPLATE");
    expect(u.searchParams.get("text")).toBe("Reunión con GallaDev");
    expect(u.searchParams.get("dates")).toBe("20261230T090000Z/20261230T093000Z");
    expect(u.searchParams.get("location")).toBe("https://whereby.com/sala?x=1&y=a%20b");
    expect(u.searchParams.get("details")).toContain("https://whereby.com/sala?x=1&y=a%20b");
  });

  it("Outlook: deeplink compose con ISO UTC", () => {
    const u = new URL(links.outlook);
    expect(u.origin + u.pathname).toBe("https://outlook.live.com/calendar/0/deeplink/compose");
    expect(u.searchParams.get("path")).toBe("/calendar/action/compose");
    expect(u.searchParams.get("subject")).toBe("Reunión con GallaDev");
    expect(u.searchParams.get("startdt")).toBe("2026-12-30T09:00:00.000Z");
    expect(u.searchParams.get("enddt")).toBe("2026-12-30T09:30:00.000Z");
    expect(u.searchParams.get("location")).toBe("https://whereby.com/sala?x=1&y=a%20b");
  });

  it("sin enlace no hay location ni details; URL no https se descarta", () => {
    for (const meetingUrl of [null, "javascript:alert(1)"]) {
      const l = buildCalendarLinks({ ...base, meetingUrl });
      expect(l.google).not.toContain("location");
      expect(l.google).not.toContain("details");
      expect(l.outlook).not.toContain("location");
      expect(l.outlook).not.toContain("body=");
    }
  });

  it("el correo los incluye (HTML escapado y texto), tras el botón, y reformula el .ics", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: link });
    expect(m.html).toContain("Añadir a Google Calendar");
    expect(m.html).toContain("Añadir a Outlook");
    expect(m.html).toContain(links.google.replace(/&/g, "&amp;"));
    expect(m.html).not.toContain(links.google + '"');
    expect(m.html.indexOf("Unirse a la videollamada")).toBeLessThan(m.html.indexOf("Añadir a Google Calendar"));
    expect(m.text).toContain(links.google);
    expect(m.text).toContain(links.outlook);
    expect(m.text).toContain("Apple Calendar");
    const en = buildConfirmationEmail({ ...base, meetingUrl: null, locale: "en" });
    expect(en.html).toContain("Add to Google Calendar");
    expect(en.text).toContain("Add to Outlook");
    expect(en.text).toContain("Apple Calendar");
  });
});

describe("ciclo de correos al cliente", () => {
  const link = "https://whereby.com/sala";

  it("acuse: pendiente, hora solicitada, enlace después, responder; sin botón ni .ics", () => {
    const m = buildClientEmail("ack", { ...base, meetingUrl: null });
    expect(m.subject).toContain("Hemos recibido");
    expect(m.text).toContain("pendiente de confirmación");
    expect(m.text).toContain("10:00–10:30");
    expect(m.text).toContain("enlace de la videollamada");
    expect(m.text).toContain("responde a este correo");
    expect(m.ics).toBeNull();
    expect(m.html).not.toContain("calendar.google.com");
    const en = buildClientEmail("ack", { ...base, meetingUrl: null, locale: "en" });
    expect(en.text).toContain("pending confirmation");
    expect(en.text).toContain("reply to this email");
  });

  it("reprogramar: nueva hora, enlace, links de calendario y .ics con mismo UID y SEQUENCE mayor", () => {
    const m = buildClientEmail("rescheduled", { ...base, meetingUrl: link, sequence: 123456 });
    expect(m.subject).toContain("ha cambiado");
    expect(m.text).toContain("Nueva fecha y hora");
    expect(m.text).toContain(link);
    expect(m.html).toContain("calendar.google.com");
    expect(m.html).toContain("outlook.live.com");
    const ics = m.ics!.content.toString();
    expect(ics).toContain("UID:eeeeeeee-0000-4000-8000-000000000001@galladev.com");
    expect(ics).toContain("SEQUENCE:123456");
    expect(ics).toContain("METHOD:PUBLISH");
    const confirmed = buildConfirmationEmail({ ...base, meetingUrl: link }).ics.content.toString();
    expect(confirmed).toContain("SEQUENCE:0");
  });

  it("cancelar: METHOD:CANCEL, STATUS:CANCELLED, mismo UID y SEQUENCE > 0, sin botón ni links", () => {
    const m = buildClientEmail("canceled", { ...base, meetingUrl: link });
    expect(m.subject).toContain("cancelada");
    expect(m.html).not.toContain("calendar.google.com");
    expect(m.html).not.toContain("Unirse");
    const ics = m.ics!.content.toString();
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("UID:eeeeeeee-0000-4000-8000-000000000001@galladev.com");
    expect(Number(/SEQUENCE:(\d+)/.exec(ics)![1])).toBeGreaterThan(0);
    expect(m.ics!.contentType).toContain("method=CANCEL");
  });

  it("recordatorio: enlace y calendarios, sin .ics, en ambos idiomas", () => {
    const es = buildClientEmail("reminder", { ...base, meetingUrl: link });
    expect(es.subject).toContain("Recordatorio");
    expect(es.html).toContain("Unirse a la videollamada");
    expect(es.html).toContain("Añadir a Google Calendar");
    expect(es.ics).toBeNull();
    const en = buildClientEmail("reminder", { ...base, meetingUrl: link, locale: "en" });
    expect(en.subject).toContain("Reminder");
    expect(en.html).toContain("Join the video call");
  });

  it("ningún tipo incluye notas internas ni enlaces no https", () => {
    for (const kind of ["ack", "confirmed", "rescheduled", "canceled", "reminder"] as const) {
      const m = buildClientEmail(kind, { ...base, meetingUrl: "javascript:alert(1)" });
      expect(m.html + m.text + (m.ics?.content.toString() ?? "")).not.toContain("javascript:");
    }
  });
});
