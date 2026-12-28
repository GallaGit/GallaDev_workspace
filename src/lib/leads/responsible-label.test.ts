import { describe, expect, it } from "vitest";
import { resolveResponsibleLabel } from "./responsible-label";

const UUID = "a3b503fe-1111-4222-8333-444455556666";
const base = { responsibleId: UUID, userId: "me-id", team: [], teamLoaded: true };

describe("resolveResponsibleLabel", () => {
  it("Admin: id sin coincidencia -> desconocido, nunca el UUID", () => {
    const r = resolveResponsibleLabel({ ...base, isAdmin: true });
    expect(r).toEqual({ kind: "unknown" });
    expect(JSON.stringify(r)).not.toContain(UUID);
  });
  it("Admin: equipo cargando -> placeholder neutro", () => {
    expect(
      resolveResponsibleLabel({ ...base, isAdmin: true, teamLoaded: false }),
    ).toEqual({ kind: "loading" });
  });
  it("Admin: usa el email cuando el miembro existe", () => {
    const team = [{ id: UUID, email: "a@b.c", role: "Seller", companyMailbox: null }];
    expect(resolveResponsibleLabel({ ...base, isAdmin: true, team })).toEqual({
      kind: "member",
      text: "a@b.c",
    });
  });
  it("Seller: otro usuario -> otra persona, sin email ni UUID", () => {
    const team = [{ id: UUID, email: "a@b.c", role: "Seller", companyMailbox: null }];
    const r = resolveResponsibleLabel({ ...base, isAdmin: false, team });
    expect(r).toEqual({ kind: "other" });
  });
  it("Seller y Admin: el propio usuario -> Tú", () => {
    for (const isAdmin of [true, false]) {
      expect(
        resolveResponsibleLabel({ ...base, isAdmin, responsibleId: "me-id" }),
      ).toEqual({ kind: "you" });
    }
  });
});
