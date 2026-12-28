import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null));
const getApiSession = vi.hoisted(() => vi.fn());
const logAudit = vi.hoisted(() => vi.fn(async () => undefined));
const adminClient = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-auth", () => ({ requireAdmin, getApiSession }));
vi.mock("@/lib/audit/log-audit", () => ({ logAudit }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: adminClient }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: vi.fn(async () => false),
}));

import { PATCH } from "@/app/api/team/route";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function setup(opts: { taken?: boolean; upsertError?: { code: string; message: string } | null } = {}) {
  const upsert = vi.fn(async () => ({ error: opts.upsertError ?? null }));
  const api: Record<string, unknown> = {};
  api.select = vi.fn(() => api);
  api.eq = vi.fn(() => api);
  api.neq = vi.fn(() => api);
  api.limit = vi.fn(async () => ({ data: opts.taken ? [{ id: "otro" }] : [] }));
  api.maybeSingle = vi.fn(async () => ({
    data: { role: "Seller", company_mailbox: null },
  }));
  api.upsert = upsert;
  adminClient.mockReturnValue({ from: () => api });
  return { upsert };
}

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue(null);
  getApiSession.mockResolvedValue({
    id: ADMIN,
    email: "ociel.galla@x.test",
    role: "Admin",
    companyMailbox: "ociel@galladev.com",
  });
});

describe("PATCH /api/team companyMailbox", () => {
  it("asigna un buzón personal válido (normalizado) y registra auditoría", async () => {
    const { upsert } = setup();
    const res = await patch({ id: TARGET, companyMailbox: " Ana@galladev.com " });
    expect(res.status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(
      { id: TARGET, company_mailbox: "ana@galladev.com" },
      { onConflict: "id" },
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "team.mailbox_changed",
        entityId: TARGET,
        diff: expect.objectContaining({ fields: ["company_mailbox"] }),
      }),
    );
    expect(await res.json()).toMatchObject({
      ok: true,
      member: { id: TARGET, companyMailbox: "ana@galladev.com" },
    });
  });

  it("null o vacío quita el buzón", async () => {
    const { upsert } = setup();
    expect((await patch({ id: TARGET, companyMailbox: null })).status).toBe(200);
    expect(upsert).toHaveBeenLastCalledWith(
      { id: TARGET, company_mailbox: null },
      { onConflict: "id" },
    );
  });

  it.each([
    ["hola@galladev.com"],
    ["ana@gmail.com"],
    ["ana"],
    ["ana@sub.galladev.com"],
    ["a b@galladev.com"],
    [42],
  ])("rechaza %s con 400 sin escribir", async (value) => {
    const { upsert } = setup();
    const res = await patch({ id: TARGET, companyMailbox: value });
    expect(res.status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("buzón ya asignado a otra cuenta → 409", async () => {
    const { upsert } = setup({ taken: true });
    const res = await patch({ id: TARGET, companyMailbox: "pedro@galladev.com" });
    expect(res.status).toBe(409);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("carrera con el índice único (23505) → 409", async () => {
    setup({ upsertError: { code: "23505", message: "dup" } });
    expect((await patch({ id: TARGET, companyMailbox: "pedro@galladev.com" })).status).toBe(409);
  });

  it("puede ir junto con role y también sin él", async () => {
    const { upsert } = setup();
    expect(
      (await patch({ id: TARGET, role: "Seller", companyMailbox: "ana@galladev.com" })).status,
    ).toBe(200);
    expect(upsert).toHaveBeenLastCalledWith(
      { id: TARGET, role: "Seller", company_mailbox: "ana@galladev.com" },
      { onConflict: "id" },
    );
    expect((await patch({ id: TARGET })).status).toBe(400);
    expect((await patch({ id: TARGET, role: "Root" })).status).toBe(400);
  });

  it("solo role sigue registrando team.role_changed", async () => {
    setup();
    expect((await patch({ id: TARGET, role: "Viewer" })).status).toBe(200);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "team.role_changed" }),
    );
  });
});
