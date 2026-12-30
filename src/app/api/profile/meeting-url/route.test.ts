import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Role = "Admin" | "Seller" | "Viewer";
let session: { id: string; email: string; role: Role } | null;
let stored: Record<string, string | null>;
const updates: Array<{ id: string; url: string | null }> = [];

vi.mock("@/lib/api-auth", () => ({
  requireApiRole: vi.fn(async (allowed: readonly string[]) => {
    const { NextResponse } = await import("next/server");
    if (!session) return NextResponse.json({ code: "unauthenticated" }, { status: 401 });
    if (!allowed.includes(session.role)) return NextResponse.json({ code: "forbidden" }, { status: 403 });
    return null;
  }),
  getApiSession: vi.fn(async () => session),
}));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  clientIp: () => "127.0.0.1",
  consumeRateLimit: vi.fn(async () => false),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_c: string, id: string) => ({
          maybeSingle: async () => ({ data: { default_meeting_url: stored[id] ?? null }, error: null }),
        }),
      }),
      update: (patch: { default_meeting_url: string | null }) => ({
        eq: async (_c: string, id: string) => {
          updates.push({ id, url: patch.default_meeting_url });
          stored[id] = patch.default_meeting_url;
          return { error: null };
        },
      }),
    }),
  }),
}));

import { GET, PUT } from "./route";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const put = (body: unknown) =>
  new Request("http://localhost/api/profile/meeting-url", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  session = { id: ME, email: "s@x.test", role: "Seller" };
  stored = { [ME]: "https://whereby.com/mia", [OTHER]: "https://whereby.com/otra" };
  updates.length = 0;
});

describe("/api/profile/meeting-url", () => {
  it("GET devuelve solo el enlace propio", async () => {
    const res = await GET();
    expect(await res.json()).toEqual({ url: "https://whereby.com/mia" });
  });

  it("PUT guarda en el perfil de la sesión, aunque el body traiga otro id", async () => {
    const res = await PUT(put({ url: "https://meet.example.com/x", id: OTHER }));
    expect(res.status).toBe(200);
    expect(updates).toEqual([{ id: ME, url: "https://meet.example.com/x" }]);
    expect(stored[OTHER]).toBe("https://whereby.com/otra");
  });

  it("vacío o null borra; no-https se rechaza", async () => {
    expect((await PUT(put({ url: "" }))).status).toBe(200);
    expect(updates.at(-1)).toEqual({ id: ME, url: null });
    expect((await PUT(put({ url: null }))).status).toBe(200);
    for (const url of ["http://x.com", "javascript:alert(1)", 5]) {
      const res = await PUT(put({ url }));
      expect(res.status).toBe(400);
    }
    expect(updates).toHaveLength(2);
  });

  it("Viewer y sin sesión quedan fuera", async () => {
    session = { id: ME, email: "v@x.test", role: "Viewer" };
    expect((await PUT(put({ url: "https://x.com" }))).status).toBe(403);
    session = null;
    expect((await GET()).status).toBe(401);
    expect(updates).toHaveLength(0);
  });
});
