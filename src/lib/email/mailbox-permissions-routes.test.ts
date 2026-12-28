import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_OCIEL,
  SELLER_NO_MAILBOX,
  SELLER_PEDRO,
  setTestActor,
} from "@/lib/email/test-actor";
import type { SessionUser } from "@/lib/auth";

const requireCorreoAccess = vi.hoisted(() =>
  vi.fn(async (): Promise<Response | null> => null),
);
const createSupabaseServerClient = vi.hoisted(() => vi.fn());
const getApiSession = vi.hoisted(() => vi.fn());
const requireAdmin = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null));
const resolveAttachmentMailbox = vi.hoisted(() => vi.fn());
const sendCompose = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-auth", async () =>
  (await import("@/lib/email/test-actor")).correoAuthMock(requireCorreoAccess, {
    getApiSession,
    requireAdmin,
  }),
);
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: vi.fn(async () => false),
}));
vi.mock("@/lib/email/attachment-download", async (orig) => ({
  ...(await orig<typeof import("@/lib/email/attachment-download")>()),
  resolveAttachmentMailbox,
  resolveAttachmentContext: vi.fn(async () => null),
  resolveAttachmentDownload: vi.fn(async () => ({ ok: false, reason: "not-found" })),
}));
vi.mock("@/lib/email/send-compose", () => ({ sendCompose }));
vi.mock("@/lib/email/send-reply", () => ({ sendReply: vi.fn() }));
vi.mock("@/lib/email/send-forward", () => ({ sendForward: vi.fn() }));

const ID = "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd";
const LEAD = "33333333-3333-4333-8333-333333333333";
const ctx = { params: Promise.resolve({ id: ID }) };

type Call = { table: string; method: string; args: unknown[] };

/** Cliente chainable: registra cada llamada y resuelve con `rows`. */
function fakeClient(rows: unknown, single: unknown = rows) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const api: Record<string, unknown> = {};
      const chain = (method: string) =>
        vi.fn((...args: unknown[]) => {
          calls.push({ table, method, args });
          return api;
        });
      for (const m of [
        "select", "eq", "is", "not", "in", "order", "range", "limit", "gte",
        "neq", "update", "insert", "delete", "textSearch", "upsert",
      ]) {
        api[m] = chain(m);
      }
      api.single = vi.fn(async () => ({ data: single, error: null }));
      api.maybeSingle = vi.fn(async () => ({ data: single, error: null }));
      api.then = (res: (v: unknown) => unknown, rej: (r: unknown) => unknown) =>
        Promise.resolve({ data: rows, error: null, count: 0 }).then(res, rej);
      return api;
    },
  };
  return { client, calls };
}

const inMailboxes = (calls: Call[]) =>
  calls.find((c) => c.method === "in" && c.args[0] === "mailbox_address")?.args[1];

function req(url: string, init?: RequestInit) {
  return new Request(`http://localhost${url}`, init);
}
function json(url: string, method: string, body: unknown) {
  return req(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireCorreoAccess.mockResolvedValue(null);
  requireAdmin.mockResolvedValue(null);
  setTestActor(ADMIN_OCIEL);
});

const CASES: Array<[string, SessionUser, string[], string[]]> = [
  ["Admin con ociel@", ADMIN_OCIEL, ["hola@galladev.com", "ociel@galladev.com"], ["pedro@galladev.com", "ana@galladev.com"]],
  ["Seller con pedro@", SELLER_PEDRO, ["hola@galladev.com", "pedro@galladev.com"], ["ociel@galladev.com", "ana@galladev.com"]],
  ["Seller sin buzón", SELLER_NO_MAILBOX, ["hola@galladev.com"], ["ociel@galladev.com", "pedro@galladev.com"]],
];

describe.each(CASES)("%s", (_name, actor, allowed, forbidden) => {
  beforeEach(() => setTestActor(actor));

  it("GET /threads restringe a sus buzones, también con lead_id, y 403 con buzón ajeno", async () => {
    const { GET } = await import("@/app/api/email/threads/route");
    for (const qs of ["", `?lead_id=${LEAD}`]) {
      const fake = fakeClient([]);
      createSupabaseServerClient.mockResolvedValue(fake.client);
      const res = await GET(req(`/api/email/threads${qs}`));
      expect(res.status).toBe(200);
      expect(inMailboxes(fake.calls)).toEqual(allowed);
    }
    const own = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(own.client);
    await GET(req(`/api/email/threads?mailbox=${allowed[allowed.length - 1]}`));
    expect(inMailboxes(own.calls)).toEqual([allowed[allowed.length - 1]]);
    for (const other of forbidden) {
      const fake = fakeClient([]);
      createSupabaseServerClient.mockResolvedValue(fake.client);
      const res = await GET(req(`/api/email/threads?mailbox=${other}`));
      expect(res.status).toBe(403);
      expect(fake.calls).toEqual([]);
    }
  });

  it("GET /threads/unread-count restringe y devuelve 403 con buzón ajeno", async () => {
    const { GET } = await import("@/app/api/email/threads/unread-count/route");
    const fake = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(fake.client);
    expect((await GET(req("/api/email/threads/unread-count"))).status).toBe(200);
    expect(inMailboxes(fake.calls)).toEqual(allowed);
    const res = await GET(req(`/api/email/threads/unread-count?mailbox=${forbidden[0]}`));
    expect(res.status).toBe(403);
  });

  it("PATCH masivo de hilos solo toca sus buzones", async () => {
    const { PATCH } = await import("@/app/api/email/threads/route");
    const fake = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(fake.client);
    const res = await PATCH(json("/api/email/threads", "PATCH", { ids: [ID], is_read: true }));
    expect(res.status).toBe(200);
    expect(inMailboxes(fake.calls)).toEqual(allowed);
  });

  it("GET/PATCH /threads/[id]: 404 si el hilo es de un buzón ajeno", async () => {
    const { GET, PATCH } = await import("@/app/api/email/threads/[id]/route");
    for (const mb of forbidden) {
      const fake = fakeClient([], { id: ID, mailbox_address: mb });
      createSupabaseServerClient.mockResolvedValue(fake.client);
      expect((await GET(req(`/api/email/threads/${ID}`), ctx)).status).toBe(404);
    }
    const ok = fakeClient([], { id: ID, mailbox_address: allowed[allowed.length - 1] });
    createSupabaseServerClient.mockResolvedValue(ok.client);
    expect((await GET(req(`/api/email/threads/${ID}`), ctx)).status).toBe(200);

    const patch = fakeClient([], { id: ID });
    createSupabaseServerClient.mockResolvedValue(patch.client);
    await PATCH(json(`/api/email/threads/${ID}`, "PATCH", { is_read: true }), ctx);
    expect(inMailboxes(patch.calls)).toEqual(allowed);
  });

  it("reply y forward: 404 si el hilo es de un buzón ajeno", async () => {
    const { POST: reply } = await import("@/app/api/email/threads/[id]/reply/route");
    const { POST: forward } = await import("@/app/api/email/threads/[id]/forward/route");
    const fake = fakeClient([], { id: ID, lead_id: null, mailbox_address: forbidden[0] });
    createSupabaseServerClient.mockResolvedValue(fake.client);
    expect((await reply(json(`/api/email/threads/${ID}/reply`, "POST", { text: "x" }), ctx)).status).toBe(404);
    expect(
      (await forward(json(`/api/email/threads/${ID}/forward`, "POST", { to: "a@b.com", text: "x" }), ctx)).status,
    ).toBe(404);
  });

  it("compose: 403 desde un buzón ajeno; permitido desde los propios", async () => {
    const { POST } = await import("@/app/api/email/compose/route");
    sendCompose.mockResolvedValue({ sent: true, threadId: "t", messageId: "m" });
    const body = (mailbox: string) => ({ mailbox, to: "c@example.com", subject: "S", text: "T" });
    for (const mb of forbidden) {
      expect((await POST(json("/api/email/compose", "POST", body(mb)))).status).toBe(403);
    }
    expect(sendCompose).not.toHaveBeenCalled();
    for (const mb of allowed) {
      expect((await POST(json("/api/email/compose", "POST", body(mb)))).status).toBe(201);
    }
  });

  it("drafts: lista filtrada y 403 al crear en buzón ajeno", async () => {
    const { GET, POST } = await import("@/app/api/email/drafts/route");
    const fake = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(fake.client);
    expect((await GET(req("/api/email/drafts"))).status).toBe(200);
    expect(inMailboxes(fake.calls)).toEqual(allowed);
    const leadFake = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(leadFake.client);
    await GET(req(`/api/email/drafts?leadId=${LEAD}`));
    expect(inMailboxes(leadFake.calls)).toEqual(allowed);

    const write = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(write.client);
    const res = await POST(
      json("/api/email/drafts", "POST", { mailbox: forbidden[0], to: "a@b.com", subject: "S", bodyText: "B" }),
    );
    expect(res.status).toBe(403);
    expect(write.calls.some((c) => c.method === "insert" || c.method === "update")).toBe(false);
  });

  it("DELETE /drafts/[id] solo borra en sus buzones", async () => {
    const { DELETE } = await import("@/app/api/email/drafts/[id]/route");
    const fake = fakeClient([], { id: ID });
    createSupabaseServerClient.mockResolvedValue(fake.client);
    await DELETE(req(`/api/email/drafts/${ID}`, { method: "DELETE" }), ctx);
    expect(inMailboxes(fake.calls)).toEqual(allowed);
  });

  it("adjuntos: 404 si el hilo padre es de un buzón ajeno", async () => {
    const { GET } = await import("@/app/api/email/attachments/[id]/route");
    const { GET: file } = await import("@/app/api/email/attachments/[id]/file/route");
    createSupabaseServerClient.mockResolvedValue({});
    resolveAttachmentMailbox.mockResolvedValue(forbidden[0]);
    expect((await GET(req(`/api/email/attachments/${ID}`), ctx)).status).toBe(404);
    expect((await file(req(`/api/email/attachments/${ID}/file`), ctx)).status).toBe(404);
    resolveAttachmentMailbox.mockResolvedValue(null);
    expect((await GET(req(`/api/email/attachments/${ID}`), ctx)).status).toBe(404);
    resolveAttachmentMailbox.mockResolvedValue(allowed[0]);
    const { resolveAttachmentDownload } = await import("@/lib/email/attachment-download");
    expect(resolveAttachmentDownload).not.toHaveBeenCalled();
    await GET(req(`/api/email/attachments/${ID}`), ctx);
    expect(resolveAttachmentDownload).toHaveBeenCalledTimes(1);
  });

  it("firmas: GET solo sus buzones y PUT 403 en buzón ajeno", async () => {
    const { GET, PUT } = await import("@/app/api/email/signatures/route");
    const fake = fakeClient([
      ...[...allowed, ...forbidden].map((m) => ({ mailbox_address: m, signature: `firma ${m}` })),
    ]);
    createSupabaseServerClient.mockResolvedValue(fake.client);
    const res = await GET(req("/api/email/signatures"));
    const body = await res.json();
    expect(Object.keys(body.signatures)).toEqual(allowed);
    expect(inMailboxes(fake.calls)).toEqual(allowed);

    getApiSession.mockResolvedValue(actor);
    const w = fakeClient([]);
    createSupabaseServerClient.mockResolvedValue(w.client);
    const put = await PUT(
      json("/api/email/signatures", "PUT", { mailbox: forbidden[0], signature: "x" }),
    );
    expect(put.status).toBe(403);
    expect(w.calls.some((c) => c.method === "upsert")).toBe(false);
  });
});
