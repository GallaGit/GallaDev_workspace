import { describe, expect, it } from "vitest";
import {
  DOMAIN_LEARN_THRESHOLD,
  domainsToLearn,
  isFreemailDomain,
  isLearnableDomain,
  isOwnDomain,
  learnableAddresses,
} from "./spam-learning";

describe("exclusiones de dominio", () => {
  it.each(["gmail.com", "Outlook.com", "hotmail.es", "yahoo.com", "icloud.com", "proton.me", "gmx.net", "mail.yahoo.com"])(
    "%s es de correo gratuito: no se aprende el dominio",
    (d) => {
      expect(isFreemailDomain(d)).toBe(true);
      expect(isLearnableDomain(d)).toBe(false);
    },
  );
  it("los dominios propios no se aprenden", () => {
    expect(isOwnDomain("galladev.com")).toBe(true);
    expect(isOwnDomain("mail.galladev.com")).toBe(true);
    expect(isLearnableDomain("galladev.com")).toBe(false);
  });
  it("un dominio de empresa sí", () => {
    expect(isLearnableDomain("spammer.example")).toBe(true);
    expect(isFreemailDomain("notgmail.com")).toBe(false);
  });
});

describe("learnableAddresses", () => {
  it("normaliza, deduplica y excluye direcciones propias y no válidas", () => {
    expect(
      learnableAddresses(["A@Spam.com", "a@spam.com", "hola@galladev.com", "x@mail.galladev.com", "sin-arroba", "", null, "p@gmail.com"]),
    ).toEqual(["a@spam.com", "p@gmail.com"]);
  });
});

describe("domainsToLearn", () => {
  const none = new Map<string, Set<string>>();
  it("aprende el dominio al llegar al umbral de direcciones distintas", () => {
    expect(DOMAIN_LEARN_THRESHOLD).toBe(3);
    expect(domainsToLearn(["a@x.com", "b@x.com"], none)).toEqual([]);
    expect(domainsToLearn(["a@x.com", "b@x.com", "c@x.com"], none)).toEqual(["x.com"]);
  });
  it("cuenta también las direcciones ya bloqueadas", () => {
    const known = new Map([["x.com", new Set(["a@x.com", "b@x.com"])]]);
    expect(domainsToLearn(["c@x.com"], known)).toEqual(["x.com"]);
    expect(domainsToLearn(["a@x.com"], known)).toEqual([]);
  });
  it("nunca aprende dominios gratuitos ni propios, aunque haya muchas direcciones", () => {
    expect(domainsToLearn(["a@gmail.com", "b@gmail.com", "c@gmail.com", "d@gmail.com"], none)).toEqual([]);
    expect(domainsToLearn(["a@galladev.com", "b@galladev.com", "c@galladev.com"], none)).toEqual([]);
  });
});
