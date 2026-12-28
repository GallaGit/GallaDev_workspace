import { beforeEach, describe, expect, it, vi } from "vitest";
import { getApiSession } from "@/lib/api-auth";
import { getSessionLeadRepository } from "@/lib/repository/get-repository";
import { cleanupEventAttendeesAfterReassign } from "@/lib/events/lead-reassign";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-auth", () => ({
  requireApiSession: vi.fn(async () => null),
  requireLeadWriter: vi.fn(async () => null),
  getApiSession: vi.fn(),
}));
vi.mock("@/lib/repository/get-repository", () => ({ getSessionLeadRepository: vi.fn() }));
vi.mock("@/lib/audit/log-audit", () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/leads/enforce-lead-write", () => ({
  constrainLeadPatch: vi.fn(async (_r: unknown, _id: string, patch: unknown) => ({ ok: true, patch })),
  filterReadableLeads: vi.fn(async (l: unknown[]) => l),
}));
vi.mock("@/lib/events/lead-reassign", () => ({
  cleanupEventAttendeesAfterReassign: vi.fn(async () => undefined),
}));

const admin = { id: "admin-1", email: "a@x.test", role: "Admin" as const, companyMailbox: null };
const S2 = "22222222-2222-4222-8222-222222222222";

const patch = (body: unknown) =>
  new Request("http://localhost/api/leads/lead-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getApiSession).mockResolvedValue(admin);
  vi.mocked(getSessionLeadRepository).mockResolvedValue({
    get: vi.fn(async () => ({ id: "lead-1", responsibleId: "old" })),
    update: vi.fn(async (id: string, p: object) => ({ id, ...p })),
  } as never);
});

describe("PATCH /api/leads/:id y asistentes de eventos", () => {
  it("al cambiar el responsable limpia asistentes de los eventos del lead", async () => {
    const { PATCH } = await import("@/app/api/leads/[id]/route");
    const res = await PATCH(patch({ responsibleId: S2 }), { params: Promise.resolve({ id: "lead-1" }) });
    expect(res.status).toBe(200);
    expect(cleanupEventAttendeesAfterReassign).toHaveBeenCalledWith(admin, "lead-1", S2);
  });

  it("también al dejarlo sin responsable", async () => {
    const { PATCH } = await import("@/app/api/leads/[id]/route");
    await PATCH(patch({ responsibleId: null }), { params: Promise.resolve({ id: "lead-1" }) });
    expect(cleanupEventAttendeesAfterReassign).toHaveBeenCalledWith(admin, "lead-1", null);
  });

  it("no limpia si el parche no toca el responsable", async () => {
    const { PATCH } = await import("@/app/api/leads/[id]/route");
    await PATCH(patch({ status: "Validado" }), { params: Promise.resolve({ id: "lead-1" }) });
    expect(cleanupEventAttendeesAfterReassign).not.toHaveBeenCalled();
  });
});
