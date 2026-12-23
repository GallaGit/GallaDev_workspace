import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireCorreoAccess = vi.hoisted(() => vi.fn());
const insert = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-auth", () => ({ requireCorreoAccess }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: [{ id: "1", field: "sender", value: "promo", action: "spam" }], error: null }),
      }),
      insert: (row: unknown) => ({ select: () => ({ single: async () => insert(row) }) }),
      update: (row: unknown) => ({
        eq: (_c: string, id: string) => ({ select: () => ({ maybeSingle: async () => update(row, id) }) }),
      }),
      delete: () => ({ eq: async (_c: string, id: string) => del(id) }),
    }),
  }),
}));

import { DELETE, GET, PATCH, POST } from "@/app/api/email/filter-rules/route";

const URL_ = "http://localhost/api/email/filter-rules";
const ID = "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd";
const send = (method: "POST" | "PATCH", body: unknown, qs = "") =>
  (method === "POST" ? POST : PATCH)(
    new Request(URL_ + qs, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const valid = { field: "subject", value: "Promo", action: "trash" };

describe("/api/email/filter-rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireCorreoAccess.mockResolvedValue(null);
    insert.mockResolvedValue({ data: { id: "2", ...valid, value: "promo" }, error: null });
    update.mockResolvedValue({ data: { id: ID, ...valid, value: "promo" }, error: null });
    del.mockResolvedValue({ error: null });
  });

  it("exige acceso a Correo", async () => {
    requireCorreoAccess.mockResolvedValue(NextResponse.json({ ok: false }, { status: 403 }));
    expect((await GET(new Request(URL_))).status).toBe(403);
    expect((await send("POST", valid)).status).toBe(403);
    expect((await send("PATCH", valid, `?id=${ID}`)).status).toBe(403);
    expect((await DELETE(new Request(`${URL_}?id=${ID}`, { method: "DELETE" }))).status).toBe(403);
    expect(insert).not.toHaveBeenCalled();
  });

  it("GET lista las reglas", async () => {
    expect((await (await GET(new Request(URL_))).json()).rules).toHaveLength(1);
  });

  it("POST normaliza y guarda", async () => {
    expect((await send("POST", valid)).status).toBe(200);
    expect(insert).toHaveBeenCalledWith({ field: "subject", value: "promo", action: "trash" });
  });

  it("POST rechaza datos no válidos y duplicados (409)", async () => {
    expect((await send("POST", { ...valid, value: "ab" })).status).toBe(400);
    expect((await send("POST", { ...valid, action: "delete" })).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
    insert.mockResolvedValue({ data: null, error: { code: "23505" } });
    expect((await send("POST", valid)).status).toBe(409);
  });

  it("PATCH edita por id; valida UUID y 404 si no existe", async () => {
    expect((await send("PATCH", valid, `?id=${ID}`)).status).toBe(200);
    expect(update).toHaveBeenCalledWith({ field: "subject", value: "promo", action: "trash" }, ID);
    expect((await send("PATCH", valid, "?id=x")).status).toBe(400);
    update.mockResolvedValue({ data: null, error: null });
    expect((await send("PATCH", valid, `?id=${ID}`)).status).toBe(404);
  });

  it("DELETE borra por id y valida el UUID", async () => {
    expect((await DELETE(new Request(`${URL_}?id=${ID}`, { method: "DELETE" }))).status).toBe(200);
    expect(del).toHaveBeenCalledWith(ID);
    expect((await DELETE(new Request(`${URL_}?id=x`, { method: "DELETE" }))).status).toBe(400);
  });
});
