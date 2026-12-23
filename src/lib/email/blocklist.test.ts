import { describe, expect, it } from "vitest";
import {
  matchBlockedSender,
  normalizeBlockValue,
  parseBlockPayload,
  senderDomain,
} from "./blocklist";

describe("senderDomain", () => {
  it("devuelve el dominio en minúsculas o null", () => {
    expect(senderDomain("Ana@Example.COM")).toBe("example.com");
    expect(senderDomain("sin-arroba")).toBeNull();
    expect(senderDomain("a@")).toBeNull();
    expect(senderDomain(null)).toBeNull();
  });
});

describe("normalizeBlockValue", () => {
  it("normaliza direcciones y dominios", () => {
    expect(normalizeBlockValue("address", " Spam@Bad.COM ")).toBe("spam@bad.com");
    expect(normalizeBlockValue("domain", "@Bad.com")).toBe("bad.com");
    expect(normalizeBlockValue("domain", "bad.com")).toBe("bad.com");
  });

  it("rechaza valores no válidos", () => {
    expect(normalizeBlockValue("address", "bad.com")).toBeNull();
    expect(normalizeBlockValue("address", "a b@x.com")).toBeNull();
    expect(normalizeBlockValue("domain", "localhost")).toBeNull();
    expect(normalizeBlockValue("domain", "bad.com/ruta")).toBeNull();
    expect(normalizeBlockValue("domain", "")).toBeNull();
  });
});

describe("parseBlockPayload", () => {
  it("acepta kind + value", () => {
    expect(parseBlockPayload({ kind: "domain", value: "Bad.com" })).toEqual({
      ok: true,
      value: { kind: "domain", value: "bad.com" },
    });
  });

  it("rechaza tipos, campos extra y valores no válidos", () => {
    expect(parseBlockPayload(null).ok).toBe(false);
    expect(parseBlockPayload({ kind: "ip", value: "1.2.3.4" }).ok).toBe(false);
    expect(parseBlockPayload({ kind: "address", value: "nope" }).ok).toBe(false);
    expect(parseBlockPayload({ kind: "domain", value: "a.com", x: 1 })).toEqual({
      ok: false,
      error: "Campo no permitido",
    });
  });
});

describe("matchBlockedSender", () => {
  const rules = [
    { kind: "address" as const, value: "spam@ok.com" },
    { kind: "domain" as const, value: "bad.com" },
  ];

  it("bloquea la dirección exacta y no otras del mismo dominio", () => {
    expect(matchBlockedSender("Spam@ok.com", rules)).toEqual(rules[0]);
    expect(matchBlockedSender("otro@ok.com", rules)).toBeNull();
  });

  it("bloquea todo el dominio y sus subdominios, pero no dominios parecidos", () => {
    expect(matchBlockedSender("a@bad.com", rules)).toEqual(rules[1]);
    expect(matchBlockedSender("a@mail.bad.com", rules)).toEqual(rules[1]);
    expect(matchBlockedSender("a@notbad.com", rules)).toBeNull();
    expect(matchBlockedSender("a@bad.com.evil.io", rules)).toBeNull();
  });

  it("sin dirección válida no bloquea", () => {
    expect(matchBlockedSender("", rules)).toBeNull();
    expect(matchBlockedSender("sin-arroba", rules)).toBeNull();
  });
});
