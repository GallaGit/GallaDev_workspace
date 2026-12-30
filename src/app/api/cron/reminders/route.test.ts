import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const runReminders = vi.hoisted(() => vi.fn(async () => ({ considered: 2, sent: 1, skipped: 1, failed: 0 })));
vi.mock("@/lib/events/reminders", async (orig) => ({ ...(await orig<object>()), runReminders }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));

import { GET } from "./route";

const call = (auth?: string, qs = "") =>
  GET(new Request(`http://localhost/api/cron/reminders${qs}`, { headers: auth ? { authorization: auth } : {} }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/cron/reminders", () => {
  it("401 sin secreto, con secreto erróneo o sin CRON_SECRET configurado", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-s3cret-s3cret-s3cret-0123456789");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect(runReminders).not.toHaveBeenCalled();
  });

  it("con el secreto ejecuta y devuelve solo recuentos; window_hours se acota", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-s3cret-s3cret-s3cret-0123456789");
    const res = await call("Bearer s3cret-s3cret-s3cret-s3cret-0123456789", "?window_hours=48");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, windowHours: 48, considered: 2, sent: 1, skipped: 1, failed: 0 });
    expect(runReminders).toHaveBeenCalledWith(expect.any(Function), { windowHours: 48 });
    await call("Bearer s3cret-s3cret-s3cret-s3cret-0123456789", "?window_hours=9999");
    expect(runReminders).toHaveBeenLastCalledWith(expect.any(Function), { windowHours: 72 });
    await call("Bearer s3cret-s3cret-s3cret-s3cret-0123456789");
    expect(runReminders).toHaveBeenLastCalledWith(expect.any(Function), { windowHours: 24 });
  });

  it("500 genérico si falla", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-s3cret-s3cret-s3cret-0123456789");
    runReminders.mockRejectedValueOnce(new Error("db secret detail"));
    const res = await call("Bearer s3cret-s3cret-s3cret-s3cret-0123456789");
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("db secret");
  });
});
