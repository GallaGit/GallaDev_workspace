import { describe, expect, it } from "vitest";
import { allowedMailboxesForUser, canAccessMailbox } from "./mailbox-access";
import { displayFrom, isValidPersonalCompanyMailbox } from "./mailboxes";
import { ADMIN_OCIEL, SELLER_NO_MAILBOX, SELLER_PEDRO } from "./test-actor";

describe("allowedMailboxesForUser / canAccessMailbox", () => {
  it("Admin con ociel@: hola@ y ociel@, nunca el de un Seller", () => {
    expect(allowedMailboxesForUser(ADMIN_OCIEL)).toEqual([
      "hola@galladev.com",
      "ociel@galladev.com",
    ]);
    expect(canAccessMailbox(ADMIN_OCIEL, "pedro@galladev.com")).toBe(false);
    expect(canAccessMailbox(ADMIN_OCIEL, "ana@galladev.com")).toBe(false);
  });

  it("Seller con pedro@: hola@ y pedro@, no ociel@ ni ana@", () => {
    expect(allowedMailboxesForUser(SELLER_PEDRO)).toEqual([
      "hola@galladev.com",
      "pedro@galladev.com",
    ]);
    expect(canAccessMailbox(SELLER_PEDRO, "ociel@galladev.com")).toBe(false);
    expect(canAccessMailbox(SELLER_PEDRO, "ana@galladev.com")).toBe(false);
  });

  it("Seller sin buzón personal: solo hola@", () => {
    expect(allowedMailboxesForUser(SELLER_NO_MAILBOX)).toEqual(["hola@galladev.com"]);
    expect(canAccessMailbox(SELLER_NO_MAILBOX, "ociel@galladev.com")).toBe(false);
  });

  it("Viewer queda sin buzones aunque tenga company_mailbox", () => {
    const viewer = { role: "Viewer" as const, companyMailbox: "x@galladev.com" };
    expect(allowedMailboxesForUser(viewer)).toEqual([]);
    expect(canAccessMailbox(viewer, "hola@galladev.com")).toBe(false);
  });

  it("buzón vacío o nulo nunca es accesible", () => {
    expect(canAccessMailbox(ADMIN_OCIEL, null)).toBe(false);
    expect(canAccessMailbox(ADMIN_OCIEL, "")).toBe(false);
  });
});

describe("isValidPersonalCompanyMailbox / displayFrom", () => {
  it("valida formato y rechaza hola@, mayúsculas y otros dominios", () => {
    expect(isValidPersonalCompanyMailbox("ana.perez+x@galladev.com")).toBe(true);
    expect(isValidPersonalCompanyMailbox("hola@galladev.com")).toBe(false);
    expect(isValidPersonalCompanyMailbox("Ana@galladev.com")).toBe(false);
    expect(isValidPersonalCompanyMailbox("ana@gmail.com")).toBe(false);
    expect(isValidPersonalCompanyMailbox("ana@sub.galladev.com")).toBe(false);
    expect(isValidPersonalCompanyMailbox(null)).toBe(false);
  });

  it("displayFrom deriva el nombre de la parte local", () => {
    expect(displayFrom("hola@galladev.com").from).toBe("GallaDev <hola@galladev.com>");
    expect(displayFrom("ociel@galladev.com").from).toBe("Ociel <ociel@galladev.com>");
    expect(displayFrom("ana.perez@galladev.com")).toEqual({
      address: "ana.perez@galladev.com",
      name: "Ana Perez",
      from: "Ana Perez <ana.perez@galladev.com>",
    });
  });
});
