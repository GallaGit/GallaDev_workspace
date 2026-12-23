import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  SENDER_RATE_MAX_PER_ADDRESS,
  SENDER_RATE_MAX_PER_DOMAIN,
  exceedsSenderRate,
} from "./inbound-guards";
import { isSenderOverRate } from "./sender-rate-store";

describe("exceedsSenderRate", () => {
  it("bajo los límites: no", () => {
    expect(exceedsSenderRate({ address: SENDER_RATE_MAX_PER_ADDRESS - 1, domain: 0 })).toBe(false);
    expect(exceedsSenderRate({ address: 0, domain: SENDER_RATE_MAX_PER_DOMAIN - 1 })).toBe(false);
  });
  it("el mensaje número max+1 de una dirección o dominio supera el límite", () => {
    expect(exceedsSenderRate({ address: SENDER_RATE_MAX_PER_ADDRESS, domain: 0 })).toBe(true);
    expect(exceedsSenderRate({ address: 0, domain: SENDER_RATE_MAX_PER_DOMAIN })).toBe(true);
  });
});

function fakeAdmin(counts: { address: number; domain: number }, error = false) {
  const calls: { eq: [string, unknown][]; ilike: unknown[]; gte: unknown[] } = { eq: [], ilike: [], gte: [] };
  const chain = (kind: "address" | "domain") => {
    const q: Record<string, unknown> = {};
    q.eq = (c: string, v: unknown) => {
      calls.eq.push([c, v]);
      return c === "from_address" ? Promise.resolve(error ? { error: { code: "X" } } : { count: counts.address, error: null }) : q;
    };
    q.gte = (c: string, v: unknown) => {
      calls.gte.push([c, v]);
      return q;
    };
    q.ilike = (_c: string, v: unknown) => {
      calls.ilike.push(v);
      return Promise.resolve({ count: counts.domain, error: null });
    };
    void kind;
    return q;
  };
  return {
    calls,
    from: () => ({ select: () => chain("address") }),
  } as never;
}

describe("isSenderOverRate", () => {
  it("cuenta por dirección y dominio dentro de la ventana", async () => {
    const admin = fakeAdmin({ address: SENDER_RATE_MAX_PER_ADDRESS, domain: 1 });
    expect(await isSenderOverRate(admin, "A@Spam.com", Date.parse("2026-12-01T12:00:00Z"))).toBe(true);
    const calls = (admin as unknown as { calls: { eq: [string, unknown][]; ilike: unknown[]; gte: [string, string][] } }).calls;
    expect(calls.eq).toContainEqual(["from_address", "a@spam.com"]);
    expect(calls.ilike).toContain("%@spam.com");
    expect(calls.gte[0][1]).toBe("2026-12-01T11:50:00.000Z");
  });

  it("bajo el límite: no", async () => {
    expect(await isSenderOverRate(fakeAdmin({ address: 1, domain: 2 }), "a@x.com")).toBe(false);
  });

  it("el límite de dominio también cuenta", async () => {
    expect(await isSenderOverRate(fakeAdmin({ address: 1, domain: SENDER_RATE_MAX_PER_DOMAIN }), "a@x.com")).toBe(true);
  });

  it("un error de BD no manda a Spam", async () => {
    expect(await isSenderOverRate(fakeAdmin({ address: 99, domain: 99 }, true), "a@x.com")).toBe(false);
  });

  it("no limita a los buzones propios", async () => {
    expect(await isSenderOverRate(fakeAdmin({ address: 99, domain: 99 }), "hola@galladev.com")).toBe(false);
  });
});
