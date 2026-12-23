import { describe, expect, it } from "vitest";
import { matchFilterRule, parseFilterPayload } from "./filter-rules";

describe("parseFilterPayload", () => {
  it("normaliza a minúsculas y recorta", () => {
    expect(parseFilterPayload({ field: "subject", value: "  PROMO Hoy ", action: "trash" })).toEqual({
      ok: true,
      value: { field: "subject", value: "promo hoy", action: "trash" },
    });
  });
  it("rechaza campo/acción inválidos, texto corto/largo y campos extra", () => {
    expect(parseFilterPayload({ field: "body", value: "abcd", action: "spam" }).ok).toBe(false);
    expect(parseFilterPayload({ field: "sender", value: "abcd", action: "delete" }).ok).toBe(false);
    expect(parseFilterPayload({ field: "sender", value: "ab", action: "spam" }).ok).toBe(false);
    expect(parseFilterPayload({ field: "sender", value: "x".repeat(201), action: "spam" }).ok).toBe(false);
    expect(parseFilterPayload({ field: "sender", value: "abcd", action: "spam", id: 1 }).ok).toBe(false);
    expect(parseFilterPayload(null).ok).toBe(false);
  });
});

describe("matchFilterRule", () => {
  const msg = { from: "Ventas@Promo-Mail.com", subject: "Oferta ESPECIAL" };
  it("remitente contiene", () => {
    expect(matchFilterRule(msg, [{ field: "sender", value: "ventas@", action: "spam" }])).toMatchObject({ action: "spam" });
  });
  it("dominio contiene (solo la parte del dominio)", () => {
    expect(matchFilterRule(msg, [{ field: "domain", value: "promo-mail", action: "trash" }])).toMatchObject({ action: "trash" });
    expect(matchFilterRule(msg, [{ field: "domain", value: "ventas", action: "trash" }])).toBeNull();
  });
  it("asunto contiene, sin distinguir mayúsculas", () => {
    expect(matchFilterRule(msg, [{ field: "subject", value: "especial", action: "spam" }])).toMatchObject({ field: "subject" });
  });
  it("sin coincidencia o sin reglas: null; asunto vacío no rompe", () => {
    expect(matchFilterRule(msg, [{ field: "subject", value: "factura", action: "spam" }])).toBeNull();
    expect(matchFilterRule(msg, [])).toBeNull();
    expect(matchFilterRule({ from: "a@b.com", subject: null }, [{ field: "subject", value: "abc", action: "spam" }])).toBeNull();
  });
  it("si coinciden Spam y Papelera, gana Papelera", () => {
    const hit = matchFilterRule(msg, [
      { field: "sender", value: "ventas", action: "spam" },
      { field: "subject", value: "oferta", action: "trash" },
    ]);
    expect(hit?.action).toBe("trash");
  });
});
