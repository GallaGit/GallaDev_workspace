import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireCorreoAccess = vi.hoisted(() => vi.fn());
const insert = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-auth", () => ({ requireCorreoAccess }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: [{ id: "1", kind: "domain", value: "bad.com" }], error: null }),
      }),
      insert: (row: unknown) => ({
        select: () => ({ single: async () => insert(row) }),
      }),
      delete: () => ({ eq: async (_c: string, id: string) => del(id) }),
    }),
  }),
}));

import { DELETE, GET, POST } from "@/app/api/email/blocked-senders/route";

const URL_ = "http://localhost/api/email/blocked-senders";
const post = (body: unknown) =>
  POST(
    new Request(URL_, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

describe("/api/email/blocked-senders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireCorreoAccess.mockResolvedValue(null);
    insert.mockResolvedValue({ data: { id: "2", kind: "address", value: "a@bad.com" }, error: null });
    del.mockResolvedValue({ error: null });
  });

  it("exige acceso a Correo", async () => {
    requireCorreoAccess.mockResolvedValue(NextResponse.json({ ok: false }, { status: 403 }));
    expect((await GET(new Request(URL_))).status).toBe(403);
    expect((await post({ kind: "domain", value: "bad.com" })).status).toBe(403);
    expect(insert).not.toHaveBeenCalled();
  });

  it("GET lista los bloqueos", async () => {
    const body = await (await GET(new Request(URL_))).json();
    expect(body.blocked).toHaveLength(1);
  });

  it("POST normaliza y guarda dirección o dominio", async () => {
    const res = await post({ kind: "address", value: " A@Bad.com " });
    expect(res.status).toBe(200);
    expect(insert).toHaveBeenCalledWith({ kind: "address", value: "a@bad.com" });
  });

  it("POST rechaza valores no válidos y campos extra", async () => {
    expect((await post({ kind: "domain", value: "no valido" })).status).toBe(400);
    expect((await post({ kind: "domain", value: "a.com", extra: 1 })).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });

  it("POST es idempotente con un bloqueo repetido", async () => {
    insert.mockResolvedValue({ data: null, error: { code: "23505" } });
    expect((await post({ kind: "domain", value: "bad.com" })).status).toBe(200);
  });

  it("DELETE desbloquea por id y valida el UUID", async () => {
    const id = "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd";
    expect((await DELETE(new Request(`${URL_}?id=${id}`, { method: "DELETE" }))).status).toBe(200);
    expect(del).toHaveBeenCalledWith(id);
    expect((await DELETE(new Request(`${URL_}?id=x`, { method: "DELETE" }))).status).toBe(400);
  });
});
