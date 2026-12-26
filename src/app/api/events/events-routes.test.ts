import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventStore } from "@/lib/events/fake-event-store";
import type { EventAuditEntry } from "@/lib/events/event-service";

vi.mock("server-only", () => ({}));

type Role = "Admin" | "Seller" | "Viewer";
let session: { id: string; email: string; role: Role } | null = null;
let store: FakeEventStore;
let audits: EventAuditEntry[];

vi.mock("@/lib/api-auth", () => ({
  requireApiRole: vi.fn(async (allowed: readonly string[]) => {
    const { NextResponse } = await import("next/server");
    if (!session) return NextResponse.json({ code: "unauthenticated" }, { status: 401 });
    if (!allowed.includes(session.role)) return NextResponse.json({ code: "forbidden" }, { status: 403 });
    return null;
  }),
  getApiSession: vi.fn(async () => session),
}));

vi.mock("@/lib/events/deps", () => ({
  getEventDeps: vi.fn(async () => ({
    store,
    audit: async (e: EventAuditEntry) => void audits.push(e),
  })),
}));

vi.mock("@/lib/rate-limit", () => ({
  clientIp: () => "127.0.0.1",
  consumeRateLimit: vi.fn(async () => false),
}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S1 = "11111111-1111-4111-8111-111111111111";
const V = "33333333-3333-4333-8333-333333333333";
const L1 = "aaaaaaaa-0000-4000-8000-000000000001";
const E1 = "eeeeeeee-0000-4000-8000-000000000001";

const users = {
  admin: { id: A, email: "a@x.test", role: "Admin" as const },
  seller: { id: S1, email: "s@x.test", role: "Seller" as const },
  viewer: { id: V, email: "v@x.test", role: "Viewer" as const },
};

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/api/x", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const valid = { title: "Llamada", startsAt: "2026-12-30T09:00:00Z", endsAt: "2026-12-30T09:30:00Z" };

beforeEach(() => {
  session = users.admin;
  store = new FakeEventStore();
  audits = [];
  store.profiles.set(A, "Admin");
  store.profiles.set(S1, "Seller");
  store.profiles.set(V, "Viewer");
  store.addLead({ id: L1, responsibleId: S1, nextFollowUp: "2026-12-30" });
});

describe("POST /api/events", () => {
  it("401 sin sesión, 403 para Viewer", async () => {
    const { POST } = await import("./route");
    session = null;
    expect((await POST(json("POST", valid))).status).toBe(401);
    session = users.viewer;
    expect((await POST(json("POST", valid))).status).toBe(403);
    expect(store.events.size).toBe(0);
  });

  it("201 para Seller en su lead y audita", async () => {
    const { POST } = await import("./route");
    session = users.seller;
    const res = await POST(json("POST", { ...valid, leadId: L1 }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.event).toMatchObject({ leadId: L1, status: "scheduled", timezone: "Europe/Madrid", createdBy: S1 });
    expect(audits[0]).toMatchObject({ action: "event.created", leadId: L1 });
  });

  it("400 con JSON roto o datos inválidos", async () => {
    const { POST } = await import("./route");
    expect((await POST(json("POST", "{"))).status).toBe(400);
    expect((await POST(json("POST", { ...valid, endsAt: "2026-12-30T08:00:00Z" }))).status).toBe(400);
  });
});

describe("/api/events/:id", () => {
  beforeEach(() => {
    store.seedEvent({ id: E1, leadId: L1, createdBy: A });
  });

  it("GET: Viewer lee, Seller del lead lee, Seller ajeno 404", async () => {
    const { GET } = await import("./[id]/route");
    session = users.viewer;
    expect((await GET(json("GET"), ctx(E1))).status).toBe(200);
    session = users.seller;
    expect((await GET(json("GET"), ctx(E1))).status).toBe(200);
    store.leads.get(L1)!.responsibleId = "99999999-9999-4999-8999-999999999999";
    expect((await GET(json("GET"), ctx(E1))).status).toBe(404);
  });

  it("PATCH/DELETE: Viewer 403", async () => {
    const { PATCH, DELETE } = await import("./[id]/route");
    session = users.viewer;
    expect((await PATCH(json("PATCH", { title: "x" }), ctx(E1))).status).toBe(403);
    expect((await DELETE(json("DELETE"), ctx(E1))).status).toBe(403);
    expect(store.events.has(E1)).toBe(true);
  });

  it("PATCH done registra la actividad una sola vez", async () => {
    const { PATCH } = await import("./[id]/route");
    const first = await PATCH(json("PATCH", { status: "done", outcomeNote: "ok" }), ctx(E1));
    expect(first.status).toBe(200);
    expect((await first.json()).activityRecorded).toBe(true);
    await PATCH(json("PATCH", { status: "done" }), ctx(E1));
    expect(store.activities).toHaveLength(1);
  });

  it("DELETE 200 y luego 404", async () => {
    const { DELETE } = await import("./[id]/route");
    expect((await DELETE(json("DELETE"), ctx(E1))).status).toBe(200);
    expect((await DELETE(json("DELETE"), ctx(E1))).status).toBe(404);
    expect(audits.map((a) => a.action)).toEqual(["event.deleted"]);
  });

  it("id no uuid -> 404", async () => {
    const { GET } = await import("./[id]/route");
    expect((await GET(json("GET"), ctx("nope"))).status).toBe(404);
  });
});

describe("attendees", () => {
  beforeEach(() => {
    store.seedEvent({ id: E1, leadId: L1, createdBy: A });
  });

  it("PUT valida asistentes y Viewer 403", async () => {
    const { PUT } = await import("./[id]/attendees/route");
    expect((await PUT(json("PUT", { userIds: [S1] }), ctx(E1))).status).toBe(200);
    expect((await PUT(json("PUT", { userIds: [V] }), ctx(E1))).status).toBe(400);
    session = users.viewer;
    expect((await PUT(json("PUT", { userIds: [] }), ctx(E1))).status).toBe(403);
  });

  it("GET assignable devuelve Admin y Seller del lead", async () => {
    const { GET } = await import("./[id]/attendees/assignable/route");
    const res = await GET(json("GET"), ctx(E1));
    const body = await res.json();
    expect(body.users.map((u: { id: string }) => u.id).sort()).toEqual([A, S1].sort());
    session = users.viewer;
    expect((await GET(json("GET"), ctx(E1))).status).toBe(403);
  });
});

describe("GET /api/calendar", () => {
  const url = (qs: string) => new Request(`http://localhost/api/calendar?${qs}`);
  const range = "from=2026-12-01T00:00:00%2B01:00&to=2027-01-01T00:00:00%2B01:00";

  it("devuelve eventos y next_follow_up como avisos de día completo", async () => {
    const { GET } = await import("@/app/api/calendar/route");
    store.seedEvent({ id: E1, leadId: L1, createdBy: A });
    const res = await GET(url(range));
    expect(res.status).toBe(200);
    const { items } = await res.json();
    expect(items.map((i: { kind: string }) => i.kind).sort()).toEqual(["event", "follow_up"]);
    expect(items.find((i: { kind: string }) => i.kind === "follow_up")).toMatchObject({
      allDay: true,
      readOnly: true,
      date: "2026-12-30",
    });
  });

  it("Viewer puede leer; sin sesión 401; rango inválido 400", async () => {
    const { GET } = await import("@/app/api/calendar/route");
    session = users.viewer;
    expect((await GET(url(range))).status).toBe(200);
    expect((await GET(url("from=x&to=y"))).status).toBe(400);
    session = null;
    expect((await GET(url(range))).status).toBe(401);
  });
});
