import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { bookingDeepLink, bookingNotifyHtml, bookingNotifyText, type BookingEmailPayload } from "./send-booking-email";

const p: BookingEmailPayload = {
  name: "Ana <script>alert(1)</script>",
  email: "ana@example.com",
  company: "Acme & Co",
  kind: "follow_up",
  format: "video",
  duration: 30,
  startsAt: "2027-01-08T10:00:00.000Z",
  endsAt: "2027-01-08T10:30:00.000Z",
  notes: "<b>hola</b>",
  eventId: "eeeeeeee-0000-4000-8000-000000000001",
  madridDate: "2027-01-08",
};

describe("aviso interno de reserva", () => {
  it("HTML escapado, fecha legible, etiquetas traducidas, botón con enlace profundo y sin ids", () => {
    const html = bookingNotifyHtml(p);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>hola</b>");
    expect(html).toContain("Acme &amp; Co");
    expect(html).toContain("viernes, 8 de enero de 2027, 11:00–11:30");
    expect(html).toContain("Seguimiento");
    expect(html).toContain("Videollamada");
    expect(html).not.toContain("follow_up");
    expect(html).toContain("#7A1F2B");
    expect(html).toContain(
      "https://workspace.galladev.com/calendario?event=eeeeeeee-0000-4000-8000-000000000001&amp;date=2027-01-08",
    );
  });

  it("texto plano equivalente con enlace y sin etiquetas HTML ni ids crudos", () => {
    const text = bookingNotifyText(p);
    expect(text).toContain("viernes, 8 de enero de 2027, 11:00–11:30");
    expect(text).toContain(bookingDeepLink(p));
    expect(text).not.toContain("follow_up");
    expect(text).not.toMatch(/lead[_-]?id/i);
  });

  it("indica el idioma cuando es inglés", () => {
    expect(bookingNotifyText({ ...p, locale: "en" })).toContain("Inglés");
    expect(bookingNotifyText(p)).not.toContain("Inglés");
  });
});
