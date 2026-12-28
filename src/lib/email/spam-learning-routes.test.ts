import { beforeEach, describe, expect, it, vi } from "vitest";

const requireCorreoAccess = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null));
const createSupabaseServerClient = vi.hoisted(() => vi.fn());
const applySpamLearning = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@/lib/api-auth", async () => (await import("@/lib/email/test-actor")).correoAuthMock(requireCorreoAccess));
vi.mock("@/lib/audit/events", () => ({ logEmailThreadChange: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/email/spam-learning-store", () => ({ applySpamLearning }));
vi.mock("@/lib/email/sanitize-email-html", () => ({
  prepareEmailHtml: (v: string | null) => v,
  capEmailText: (v: string | null) => v,
}));

const A = "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd";
const B = "22222222-2222-4222-8222-222222222222";

function client(result: unknown) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "update", "eq", "in", "single"]) b[m] = () => b;
  b.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return { from: () => b };
}

const req = (url: string, body: unknown) =>
  new Request(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  requireCorreoAccess.mockResolvedValue(null);
});

describe("aprendizaje al marcar spam", () => {
  it("masivo: spam true aprende las direcciones de los hilos actualizados", async () => {
    createSupabaseServerClient.mockResolvedValue(
      client({
        data: [
          { id: A, from_address: "a@spam.net" },
          { id: B, from_address: "b@spam.net" },
        ],
        error: null,
      }),
    );
    const { PATCH } = await import("@/app/api/email/threads/route");
    const res = await PATCH(req("http://localhost/api/email/threads", { ids: [A, B], spam: true }));
    expect(res.status).toBe(200);
    expect(applySpamLearning).toHaveBeenCalledWith(expect.anything(), true, ["a@spam.net", "b@spam.net"]);
  });

  it("masivo: «No es spam» (spam false) olvida", async () => {
    createSupabaseServerClient.mockResolvedValue(
      client({ data: [{ id: A, from_address: "a@spam.net" }], error: null }),
    );
    const { PATCH } = await import("@/app/api/email/threads/route");
    await PATCH(req("http://localhost/api/email/threads", { ids: [A], spam: false }));
    expect(applySpamLearning).toHaveBeenCalledWith(expect.anything(), false, ["a@spam.net"]);
  });

  it("masivo: otras acciones no aprenden (spam undefined)", async () => {
    createSupabaseServerClient.mockResolvedValue(
      client({ data: [{ id: A, from_address: "a@spam.net" }], error: null }),
    );
    const { PATCH } = await import("@/app/api/email/threads/route");
    await PATCH(req("http://localhost/api/email/threads", { ids: [A], archived: true }));
    expect(applySpamLearning).toHaveBeenCalledWith(expect.anything(), undefined, ["a@spam.net"]);
  });

  it("individual: marca y desmarca con la dirección del hilo", async () => {
    createSupabaseServerClient.mockResolvedValue(
      client({ data: { id: A, from_address: "x@spam.net" }, error: null }),
    );
    const { PATCH } = await import("@/app/api/email/threads/[id]/route");
    await PATCH(req(`http://localhost/api/email/threads/${A}`, { spam: true }), {
      params: Promise.resolve({ id: A }),
    });
    expect(applySpamLearning).toHaveBeenLastCalledWith(expect.anything(), true, ["x@spam.net"]);
    await PATCH(req(`http://localhost/api/email/threads/${A}`, { spam: false }), {
      params: Promise.resolve({ id: A }),
    });
    expect(applySpamLearning).toHaveBeenLastCalledWith(expect.anything(), false, ["x@spam.net"]);
  });
});
