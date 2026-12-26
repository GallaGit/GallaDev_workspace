import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const logAudit = vi.fn(async () => undefined);
vi.mock("@/lib/audit/log-audit", () => ({ logAudit }));
vi.mock("@/lib/auth", () => ({ isAuthDisabled: () => false }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => ({})) }));

describe("getEventDeps audit", () => {
  beforeEach(() => logAudit.mockClear());

  it("usa entity event, actor de sesión y sin lead_id para reuniones internas", async () => {
    const { getEventDeps } = await import("./deps");
    const actor = { id: "u1", email: "u@x.test", role: "Seller" as const };
    const deps = await getEventDeps(actor);
    await deps.audit({ action: "event.created", entityId: "e1", leadId: null, diff: { fields: [] } });
    await deps.audit({ action: "event.updated", entityId: "e2", leadId: "l1", diff: { fields: ["type"] } });
    expect(logAudit).toHaveBeenNthCalledWith(1, expect.objectContaining({ actor, entity: "event", leadId: null }));
    expect(logAudit).toHaveBeenNthCalledWith(2, expect.objectContaining({ entity: "event", leadId: "l1" }));
  });
});
