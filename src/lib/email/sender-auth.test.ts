import { describe, expect, it } from "vitest";
import {
  assessSender,
  NO_AUTH,
  orgDomain,
  parseAuthenticationResults,
  resolveReplyTo,
  resolveSenderAuth,
  senderAuthFromStored,
  shouldSpamForAuth,
} from "./sender-auth";

describe("resolveSenderAuth", () => {
  it("lee el campo authentication de Resend (pass)", () => {
    expect(
      resolveSenderAuth({ authentication: { spf: "pass", dkim: "pass", dmarc: "pass" } }),
    ).toMatchObject({ spf: "pass", dkim: "pass", dmarc: "pass" });
  });

  it("fail se conserva y gray/none se vuelven neutral", () => {
    expect(
      resolveSenderAuth({ authentication: { spf: "fail", dkim: "gray", dmarc: "unknown" } }),
    ).toMatchObject({ spf: "fail", dkim: "neutral", dmarc: "unknown" });
  });

  it("ausente: todo «unknown» (sin datos)", () => {
    expect(resolveSenderAuth({})).toMatchObject({ spf: "unknown", dkim: "unknown", dmarc: "unknown" });
    expect(resolveSenderAuth({ authentication: null, headers: null })).toMatchObject(NO_AUTH);
  });

  it("respaldo: cabecera Authentication-Results cuando falta el campo", () => {
    const res = resolveSenderAuth({
      authentication: null,
      headers: {
        "Authentication-Results":
          "mx.example; spf=pass smtp.mailfrom=a.com; dkim=fail header.d=a.com; dmarc=fail (p=reject)",
        "Return-Path": "<bounce@mail.a.com>",
      },
    });
    expect(res).toMatchObject({ spf: "pass", dkim: "fail", dmarc: "fail", return_path: "mail.a.com" });
  });

  it("el campo de Resend manda sobre una cabecera inyectada por el emisor", () => {
    const res = resolveSenderAuth({
      authentication: { spf: "fail", dkim: "fail", dmarc: "fail" },
      headers: { "authentication-results": "spf=pass; dkim=pass; dmarc=pass" },
    });
    expect(res.dmarc).toBe("fail");
  });

  it("parseAuthenticationResults devuelve null sin resultados", () => {
    expect(parseAuthenticationResults("mx.example; auth=pass")).toBeNull();
    expect(parseAuthenticationResults(null)).toBeNull();
  });

  it("senderAuthFromStored tolera basura", () => {
    expect(senderAuthFromStored(null)).toMatchObject(NO_AUTH);
    expect(senderAuthFromStored({ spf: "pass", dkim: "xx" })).toMatchObject({ spf: "pass", dkim: "unknown" });
  });
});

describe("resolveReplyTo", () => {
  it("normaliza direcciones de Resend", () => {
    expect(resolveReplyTo({ replyTo: ["Ana <ANA@Example.com>", "ana@example.com"] })).toEqual(["ana@example.com"]);
  });
  it("respaldo en la cabecera Reply-To", () => {
    expect(resolveReplyTo({ replyTo: [], headers: { "Reply-To": "x@y.com, Z <z@y.com>" } })).toEqual(["x@y.com", "z@y.com"]);
  });
  it("sin Reply-To: lista vacía", () => {
    expect(resolveReplyTo({})).toEqual([]);
  });
});

describe("orgDomain", () => {
  it("agrupa subdominios y sufijos de segundo nivel", () => {
    expect(orgDomain("mail.example.com")).toBe("example.com");
    expect(orgDomain("a.b.example.co.uk")).toBe("example.co.uk");
    expect(orgDomain("example.com")).toBe("example.com");
  });
});

describe("assessSender", () => {
  const ok = { spf: "pass", dkim: "pass", dmarc: "pass" } as const;

  it("todo pass: no sospechoso", () => {
    expect(assessSender({ fromAddress: "a@x.com", auth: ok })).toMatchObject({ suspicious: false, reasons: [], noData: false });
  });

  it("ausencia de datos nunca es fallo", () => {
    expect(assessSender({ fromAddress: "a@x.com", auth: NO_AUTH })).toMatchObject({ suspicious: false, noData: true });
    expect(assessSender({ fromAddress: "a@x.com" })).toMatchObject({ suspicious: false, noData: true });
  });

  it("neutral (gray/softfail) no es fallo", () => {
    expect(assessSender({ fromAddress: "a@x.com", auth: { spf: "neutral", dkim: "neutral", dmarc: "neutral" } }).suspicious).toBe(false);
  });

  it.each([
    [{ spf: "fail", dkim: "pass", dmarc: "pass" }, "spf-fail"],
    [{ spf: "pass", dkim: "fail", dmarc: "pass" }, "dkim-fail"],
    [{ spf: "pass", dkim: "pass", dmarc: "fail" }, "dmarc-fail"],
  ] as const)("un fallo marca sospechoso: %o", (auth, reason) => {
    expect(assessSender({ fromAddress: "a@x.com", auth })).toMatchObject({ suspicious: true, reasons: [reason] });
  });

  it("Reply-To de otro dominio: sospechoso", () => {
    expect(assessSender({ fromAddress: "a@x.com", replyTo: ["b@evil.com"], auth: ok })).toMatchObject({
      suspicious: true,
      reasons: ["reply-to-mismatch"],
    });
  });

  it("Reply-To del mismo dominio (o subdominio): no sospechoso", () => {
    expect(assessSender({ fromAddress: "a@x.com", replyTo: ["soporte@mail.x.com"], auth: ok }).suspicious).toBe(false);
  });

  it("remitente no alineado: Return-Path ajeno y sin DKIM que pase", () => {
    const a = assessSender({
      fromAddress: "a@x.com",
      auth: { spf: "pass", dkim: "neutral", dmarc: "neutral", return_path: "bounce.evil.net" },
    });
    expect(a).toMatchObject({ suspicious: true, reasons: ["from-misaligned"] });
  });

  it("servicio de envío legítimo (Return-Path distinto pero DKIM alineado): no sospechoso", () => {
    expect(
      assessSender({
        fromAddress: "a@x.com",
        auth: { spf: "pass", dkim: "pass", dmarc: "pass", return_path: "amazonses.com" },
      }).suspicious,
    ).toBe(false);
  });
});

describe("shouldSpamForAuth", () => {
  it("solo DMARC fail manda a Spam", () => {
    expect(shouldSpamForAuth({ spf: "pass", dkim: "pass", dmarc: "fail" })).toBe(true);
    expect(shouldSpamForAuth({ spf: "fail", dkim: "fail", dmarc: "neutral" })).toBe(false);
    expect(shouldSpamForAuth({ spf: "fail", dkim: "unknown", dmarc: "unknown" })).toBe(false);
    expect(shouldSpamForAuth(NO_AUTH)).toBe(false);
  });
});
