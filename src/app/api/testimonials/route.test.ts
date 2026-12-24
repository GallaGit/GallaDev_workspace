import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signVisitorToken } from "@/lib/demo/token";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
const fetchMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "gdw_visitor" && jar.token ? { value: jar.token } : undefined,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(() => {
    throw new Error("supabase no debe abrirse");
  }),
}));

import { GET, POST } from "./route";

const SECRET = "demo-secret-0123456789";

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("DEMO_MODE_ENABLED", "true");
  vi.stubEnv("DEMO_SESSION_SECRET", SECRET);
  vi.stubEnv("TESTIMONIALS_ADMIN_SECRET", "s3cret");
  vi.stubEnv("AUTH_DISABLED", "true");
});

afterEach(() => {
  jar.token = undefined;
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/testimonials en modo demo", () => {
  beforeEach(() => {
    jar.token = signVisitorToken(SECRET).token;
  });

  it("GET devuelve reseñas ficticias sin llamar a la landing", async () => {
    const res = await GET(new Request("http://x/api/testimonials?status=all"));
    const body = await res.json();
    expect(body.demo).toBe(true);
    expect(body.testimonials.length).toBeGreaterThanOrEqual(2);
    expect(body.testimonials.length).toBeLessThanOrEqual(3);
    expect(JSON.stringify(body)).toContain("example.invalid");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POST se simula sin llamar a la landing", async () => {
    const res = await POST(
      new Request("http://x/api/testimonials", {
        method: "POST",
        body: JSON.stringify({ id: "demo-resena-1", action: "delete" }),
      }),
    );
    expect(await res.json()).toMatchObject({ ok: true, demo: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("/api/testimonials con sesión", () => {
  it("proxifica a la landing y no filtra el secreto", async () => {
    fetchMock.mockResolvedValue(Response.json({ testimonials: [] }));
    const res = await GET(new Request("http://x/api/testimonials?status=pending"));
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain("s3cret");
  });

  it("indica la variable que falta", async () => {
    vi.stubEnv("TESTIMONIALS_ADMIN_SECRET", "");
    const res = await GET(new Request("http://x/api/testimonials"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      code: "not_configured",
      missing: "TESTIMONIALS_ADMIN_SECRET",
    });
  });

  it("traduce 401 de la landing a 502 con código", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 401 }));
    const res = await GET(new Request("http://x/api/testimonials"));
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("unauthorized");
  });

  it("POST valida el cuerpo", async () => {
    const res = await POST(
      new Request("http://x/api/testimonials", {
        method: "POST",
        body: JSON.stringify({ id: "a", action: "nope" }),
      }),
    );
    expect(res.status).toBe(400);
  });
});
