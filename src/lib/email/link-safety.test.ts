import { describe, expect, it } from "vitest";
import {
  analyzeLink,
  extractLinks,
  needsLinkConfirmation,
  registrableDomain,
  visibleTextDomain,
} from "./link-safety";

describe("registrableDomain", () => {
  it("recorta subdominios y respeta co.uk", () => {
    expect(registrableDomain("mail.seur.com")).toBe("seur.com");
    expect(registrableDomain("seur.com")).toBe("seur.com");
    expect(registrableDomain("tienda.example.co.uk")).toBe("example.co.uk");
  });
});

describe("visibleTextDomain", () => {
  it("detecta texto que parece una URL o dominio", () => {
    expect(visibleTextDomain("https://www.seur.com/seguimiento")).toBe("seur.com");
    expect(visibleTextDomain("seur.com")).toBe("seur.com");
    expect(visibleTextDomain("Reprogramar mi paquete")).toBeNull();
  });
});

describe("analyzeLink", () => {
  it("dominio coincidente con el remitente: sin avisos", () => {
    const info = analyzeLink({
      href: "https://www.seur.com/track",
      text: "Seguimiento",
      senderAddress: "avisos@mail.seur.com",
    });
    expect(info?.domain).toBe("seur.com");
    expect(info?.warnings).toEqual([]);
    expect(needsLinkConfirmation(info!)).toBe(false);
  });

  it("dominio distinto al del remitente: aviso", () => {
    const info = analyzeLink({
      href: "https://seur-paquete.xyz/x",
      text: "Reprogramar",
      senderAddress: "avisos@seur.com",
    });
    expect(info?.warnings).toEqual(["sender-mismatch"]);
    expect(needsLinkConfirmation(info!)).toBe(true);
  });

  it("texto visible que parece otra URL: aviso aunque coincida con el remitente", () => {
    const info = analyzeLink({
      href: "https://evil.test/x",
      text: "https://www.seur.com/seguimiento",
      senderAddress: "avisos@evil.test",
    });
    expect(info?.warnings).toEqual(["text-mismatch"]);
  });

  it("IP y punycode", () => {
    expect(
      analyzeLink({ href: "http://192.168.1.5/x", senderAddress: "a@b.com" })?.warnings,
    ).toContain("ip-host");
    expect(
      analyzeLink({ href: "https://xn--80ak6aa92e.com/", senderAddress: "a@seur.com" })
        ?.warnings,
    ).toContain("punycode");
  });

  it("ignora esquemas que no son http(s)", () => {
    expect(analyzeLink({ href: "mailto:a@b.com" })).toBeNull();
    expect(analyzeLink({ href: "javascript:alert(1)" })).toBeNull();
    expect(analyzeLink({ href: "#" })).toBeNull();
  });
});

describe("extractLinks", () => {
  it("extrae enlaces http(s) sin repetidos con sus avisos", () => {
    const html =
      '<p><a href="https://seur.com/a">Ver</a> <a href="https://seur.com/a">Ver</a>' +
      '<a href="https://phish.test/p">https://seur.com</a><a href="mailto:x@y.com">m</a></p>';
    const links = extractLinks(html, "info@seur.com");
    expect(links.map((l) => l.domain)).toEqual(["seur.com", "phish.test"]);
    expect(links[0].warnings).toEqual([]);
    expect(links[1].warnings).toEqual(["sender-mismatch", "text-mismatch"]);
  });

  it("sin HTML no hay enlaces", () => {
    expect(extractLinks(null)).toEqual([]);
  });
});
