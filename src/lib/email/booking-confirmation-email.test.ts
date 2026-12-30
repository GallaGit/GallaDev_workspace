import { describe, expect, it } from "vitest";
import {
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
    expect(m.html).not.toContain("href=");
    expect(m.text).not.toContain("https://");
  });
  it("escapa el enlace en HTML y descarta URLs no https", () => {
    const m = buildConfirmationEmail({ ...base, meetingUrl: 'https://x.com/a"onmouseover="alert(1)' });
    expect(m.html).not.toContain('"onmouseover');
    const bad = buildConfirmationEmail({ ...base, meetingUrl: "javascript:alert(1)" });
    expect(bad.html).not.toContain("javascript:");
    expect(bad.ics.content.toString()).not.toContain("javascript:");
  });
});
