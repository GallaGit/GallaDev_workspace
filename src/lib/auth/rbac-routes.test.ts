import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSessionLeadRepository } from "@/lib/repository/get-repository";
import { runLeadAnalyze } from "@/lib/ai/run-lead-analyze";
import { AI_ANALYZE_RATE_MAX } from "@/lib/ai/require-ai-access";
import { resetRateLimits } from "@/lib/rate-limit";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: () => ({
      select: () => {
        const result = {
          data: [{ id: "admin-1", role: "Admin" }],
          error: null,
        };
        return Object.assign(Promise.resolve(result), {
          eq: () => ({ maybeSingle: async () => ({ data: { role: "Viewer" }, error: null }) }),
        });
      },
      upsert: async () => ({ error: null }),
    }),
    auth: {
      admin: {
        listUsers: async () => ({
          data: { users: [{ id: "admin-1", email: "admin@b.c" }] },
          error: null,
        }),
      },
    },
  })),
}));

vi.mock("@/lib/repository/get-repository", () => ({
  getSessionLeadRepository: vi.fn(async () => ({ marker: "session" })),
  getLeadRepository: vi.fn(() => {
    throw new Error("service_role repository must not be used");
  }),
  getActiveProvider: () => "supabase",
}));

vi.mock("@/lib/email/sanitize-email-html", () => ({
  prepareEmailHtml: (value: string | null) => value,
  capEmailText: (value: string | null) => value,
  prepareStoredEmailBodies: (html?: string, text?: string) => ({
    html: html ?? null,
    text: text ?? "",
  }),
}));

vi.mock("@/lib/ai/run-lead-analyze", () => ({
  runLeadAnalyze: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { leadId: "lead-1" },
  })),
}));

const serverClient = vi.mocked(createSupabaseServerClient);
const sessionRepo = vi.mocked(getSessionLeadRepository);
const analyze = vi.mocked(runLeadAnalyze);
const adminClient = vi.mocked(createSupabaseAdminClient);

type MockUser = { id: string; email?: string } | null;

function mockClient(user: MockUser, role: string | null): SupabaseClient {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: role ? { role } : null,
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

function asRole(role: "Admin" | "Seller" | "Viewer") {
  serverClient.mockResolvedValue(
    mockClient({ id: role.toLowerCase(), email: `${role}@b.c` }, role),
  );
}

function jsonRequest(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectForbidden(res: Response) {
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({
    ok: false,
    code: "forbidden",
    error: "No tienes permiso para realizar esta acción",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimits();
  vi.stubEnv("AUTH_DISABLED", "false");
  vi.stubEnv("NODE_ENV", "test");
});

describe("settings: solo Admin muta", () => {
  it("Seller y Viewer reciben 403 en PATCH /api/settings", async () => {
    const { PATCH } = await import("@/app/api/settings/route");
    for (const role of ["Seller", "Viewer"] as const) {
      asRole(role);
      const res = await PATCH(
        jsonRequest("http://localhost/api/settings", "PATCH", {
          ai: { provider: "openai" },
        }),
      );
      await expectForbidden(res);
    }
  });

  it("Admin pasa el gate y la validación responde 400 sin guardar", async () => {
    const { PATCH } = await import("@/app/api/settings/route");
    asRole("Admin");
    const res = await PATCH(
      jsonRequest("http://localhost/api/settings", "PATCH", {
        ai: { provider: "openai" },
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: "Datos de configuración no válidos",
    });
  });

  it("Seller y Viewer no leen settings ni estado", async () => {
    const settings = await import("@/app/api/settings/route");
    const status = await import("@/app/api/settings/status/route");
    for (const role of ["Seller", "Viewer"] as const) {
      asRole(role);
      await expectForbidden(await settings.GET());
      asRole(role);
      await expectForbidden(await status.GET());
    }
  });

  it("Seller y Viewer reciben 403 en POST /api/settings/test", async () => {
    const { POST } = await import("@/app/api/settings/test/route");
    for (const role of ["Seller", "Viewer"] as const) {
      asRole(role);
      const res = await POST(
        jsonRequest("http://localhost/api/settings/test", "POST", {
          integration: "ai",
        }),
      );
      await expectForbidden(res);
    }
  });

});

describe("escrituras de leads: Viewer denegado", () => {
  it("POST, PATCH masivo, PATCH y DELETE devuelven 403", async () => {
    asRole("Viewer");
    const list = await import("@/app/api/leads/route");
    const item = await import("@/app/api/leads/[id]/route");
    const ctx = { params: Promise.resolve({ id: "lead-1" }) };

    await expectForbidden(
      await list.POST(
        jsonRequest("http://localhost/api/leads", "POST", { companyName: "Acme" }),
      ),
    );
    await expectForbidden(
      await list.PATCH(
        jsonRequest("http://localhost/api/leads", "PATCH", {
          ids: ["lead-1"],
          patch: { favorite: true },
        }),
      ),
    );
    await expectForbidden(
      await item.PATCH(
        jsonRequest("http://localhost/api/leads/lead-1", "PATCH", {
          status: "Nuevo",
        }),
        ctx,
      ),
    );
    await expectForbidden(
      await item.DELETE(new Request("http://localhost/api/leads/lead-1", { method: "DELETE" }), ctx),
    );
    expect(sessionRepo).not.toHaveBeenCalled();
  });

  it("Viewer recibe 403 en merge y score", async () => {
    asRole("Viewer");
    const merge = await import("@/app/api/leads/merge/route");
    const score = await import("@/app/api/leads/score/route");
    await expectForbidden(
      await merge.POST(
        jsonRequest("http://localhost/api/leads/merge", "POST", {
          keepId: "a",
          archiveId: "b",
        }),
      ),
    );
    await expectForbidden(
      await score.POST(
        jsonRequest("http://localhost/api/leads/score", "POST", { ids: ["a"] }),
      ),
    );
    expect(sessionRepo).not.toHaveBeenCalled();
  });

  it("Seller puede iniciar un PATCH (pasa el gate)", async () => {
    asRole("Seller");
    const { PATCH } = await import("@/app/api/leads/[id]/route");
    const res = await PATCH(
      jsonRequest("http://localhost/api/leads/lead-1", "PATCH", {
        notes: "hola",
      }),
      { params: Promise.resolve({ id: "lead-1" }) },
    );
    expect(res.status).not.toBe(403);
    expect(sessionRepo).toHaveBeenCalled();
  });
});

describe("análisis IA", () => {
  it("Viewer recibe 403 y no llama a Groq ni al repositorio", async () => {
    asRole("Viewer");
    const analyzeRoute = await import("@/app/api/leads/[id]/analyze/route");
    const pain = await import("@/app/api/leads/pain-analysis/route");
    await expectForbidden(
      await analyzeRoute.POST(
        jsonRequest("http://localhost/api/leads/lead-1/analyze", "POST", {}),
        { params: Promise.resolve({ id: "lead-1" }) },
      ),
    );
    await expectForbidden(
      await pain.POST(
        jsonRequest("http://localhost/api/leads/pain-analysis", "POST", {
          id: "lead-1",
        }),
      ),
    );
    expect(analyze).not.toHaveBeenCalled();
    expect(sessionRepo).not.toHaveBeenCalled();
  });

  it("Seller analiza con el repositorio de sesión hasta el tope y luego 429", async () => {
    asRole("Seller");
    const { POST } = await import("@/app/api/leads/[id]/analyze/route");
    const ctx = { params: Promise.resolve({ id: "lead-1" }) };

    for (let i = 0; i < AI_ANALYZE_RATE_MAX; i += 1) {
      const res = await POST(
        jsonRequest("http://localhost/api/leads/lead-1/analyze", "POST", {}),
        ctx,
      );
      expect(res.status).toBe(200);
    }

    const blocked = await POST(
      jsonRequest("http://localhost/api/leads/lead-1/analyze", "POST", {}),
      ctx,
    );
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({
      ok: false,
      code: "rate_limited",
      error: "Demasiadas solicitudes. Inténtalo más tarde.",
    });
    expect(analyze).toHaveBeenCalledTimes(AI_ANALYZE_RATE_MAX);
    expect(analyze).toHaveBeenCalledWith(
      "lead-1",
      expect.objectContaining({ repository: { marker: "session" } }),
    );
    expect(sessionRepo).toHaveBeenCalledTimes(AI_ANALYZE_RATE_MAX);
  });

  it("pain-analysis comparte el cupo con analyze", async () => {
    asRole("Seller");
    const analyzeRoute = await import("@/app/api/leads/[id]/analyze/route");
    const pain = await import("@/app/api/leads/pain-analysis/route");
    const ctx = { params: Promise.resolve({ id: "lead-1" }) };

    for (let i = 0; i < AI_ANALYZE_RATE_MAX; i += 1) {
      const res = await analyzeRoute.POST(
        jsonRequest("http://localhost/api/leads/lead-1/analyze", "POST", {}),
        ctx,
      );
      expect(res.status).toBe(200);
    }

    const blocked = await pain.POST(
      jsonRequest("http://localhost/api/leads/pain-analysis", "POST", {
        id: "lead-1",
      }),
    );
    expect(blocked.status).toBe(429);
    expect(analyze).toHaveBeenCalledTimes(AI_ANALYZE_RATE_MAX);
  });
});

describe("correo: Admin y Seller usan el buzón; Viewer y Admin-only fuera", () => {
  it("Viewer no lista hilos de un lead ni ejecuta el backfill de vinculación", async () => {
    asRole("Viewer");
    const threads = await import("@/app/api/email/threads/route");
    const item = await import("@/app/api/email/threads/[id]/route");
    const backfill = await import("@/app/api/email/backfill-lead-links/route");
    const ctx = {
      params: Promise.resolve({
        id: "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
      }),
    };
    await expectForbidden(
      await threads.GET(
        new Request(
          "http://localhost/api/email/threads?lead_id=11111111-1111-4111-8111-111111111111",
        ),
      ),
    );
    await expectForbidden(
      await item.PATCH(
        jsonRequest("http://localhost/api/email/threads/x", "PATCH", {
          lead_id: null,
        }),
        ctx,
      ),
    );
    await expectForbidden(
      await backfill.POST(
        jsonRequest(
          "http://localhost/api/email/backfill-lead-links",
          "POST",
          {},
        ),
      ),
    );
    expect(adminClient).not.toHaveBeenCalled();
  });

  it("Viewer recibe 403 en hilos, respuesta y adjuntos; Seller sí pasa el gate", async () => {
    const threads = await import("@/app/api/email/threads/route");
    const item = await import("@/app/api/email/threads/[id]/route");
    const reply = await import("@/app/api/email/threads/[id]/reply/route");
    const attachments = await import("@/app/api/email/attachments/[id]/route");
    const attachmentFile = await import(
      "@/app/api/email/attachments/[id]/file/route"
    );
    const ctx = {
      params: Promise.resolve({
        id: "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
      }),
    };

    asRole("Viewer");
    await expectForbidden(
      await threads.GET(new Request("http://localhost/api/email/threads")),
    );
    await expectForbidden(
      await item.GET(new Request("http://localhost/api/email/threads/x"), ctx),
    );
    await expectForbidden(
      await reply.POST(
        jsonRequest("http://localhost/api/email/threads/x/reply", "POST", {
          text: "hola",
        }),
        ctx,
      ),
    );
    await expectForbidden(
      await attachments.GET(
        new Request(
          "http://localhost/api/email/attachments/ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
        ),
        ctx,
      ),
    );
    await expectForbidden(
      await attachmentFile.GET(
        new Request(
          "http://localhost/api/email/attachments/ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd/file",
        ),
        ctx,
      ),
    );

    asRole("Seller");
    const sellerGet = await threads.GET(
      new Request("http://localhost/api/email/threads"),
    );
    expect(sellerGet.status).not.toBe(401);
    expect(sellerGet.status).not.toBe(403);
    const sellerPatch = await item.PATCH(
      jsonRequest(
        "http://localhost/api/email/threads/ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
        "PATCH",
        { lead_id: "not-a-uuid" },
      ),
      ctx,
    );
    expect(sellerPatch.status).toBe(400);
  });

  it("Seller no ejecuta backfill, retención ni importación heredada", async () => {
    asRole("Seller");
    const backfillBodies = await import("@/app/api/email/backfill-bodies/route");
    const backfillLinks = await import(
      "@/app/api/email/backfill-lead-links/route"
    );
    const legacy = await import(
      "@/app/api/email/drafts/import-legacy-leads/route"
    );
    const signatures = await import("@/app/api/email/signatures/route");
    await expectForbidden(
      await backfillBodies.POST(
        jsonRequest("http://localhost/api/email/backfill-bodies", "POST", {}),
      ),
    );
    await expectForbidden(
      await backfillLinks.POST(
        jsonRequest("http://localhost/api/email/backfill-lead-links", "POST", {}),
      ),
    );
    await expectForbidden(
      await legacy.POST(
        jsonRequest(
          "http://localhost/api/email/drafts/import-legacy-leads",
          "POST",
          { dryRun: true },
        ),
      ),
    );
    await expectForbidden(
      await signatures.PUT(
        jsonRequest("http://localhost/api/email/signatures", "PUT", {
          mailbox: "hola@galladev.com",
          signature: "x",
        }),
      ),
    );
    expect(adminClient).not.toHaveBeenCalled();
  });

  it("Viewer no obtiene hilos de ninguna carpeta ni cuenta de las rutas /correo", async () => {
    asRole("Viewer");
    const threads = await import("@/app/api/email/threads/route");
    const unread = await import("@/app/api/email/threads/unread-count/route");
    for (const view of ["inbox", "sent", "archived", "trash"]) {
      for (const mailbox of ["", "&mailbox=hola%40galladev.com", "&mailbox=ociel%40galladev.com"]) {
        await expectForbidden(
          await threads.GET(
            new Request(`http://localhost/api/email/threads?view=${view}${mailbox}`),
          ),
        );
      }
    }
    await expectForbidden(
      await unread.GET(
        new Request(
          "http://localhost/api/email/threads/unread-count?mailbox=hola%40galladev.com",
        ),
      ),
    );
    expect(adminClient).not.toHaveBeenCalled();
  });

  it("Seller pasa el gate en acciones masivas y en el contador de no leídos", async () => {
    asRole("Seller");
    const threads = await import("@/app/api/email/threads/route");
    const unread = await import("@/app/api/email/threads/unread-count/route");
    const bulk = await threads.PATCH(
      jsonRequest("http://localhost/api/email/threads", "PATCH", {
        ids: ["no-uuid"],
        archived: true,
      }),
    );
    // Pasa el rol; el body inválido o la consulta no debe ser un 403.
    expect(bulk.status).not.toBe(401);
    expect(bulk.status).not.toBe(403);
    const count = await unread.GET(
      new Request("http://localhost/api/email/threads/unread-count"),
    );
    expect(count.status).not.toBe(401);
    expect(count.status).not.toBe(403);
  });

  it("Admin no enlaza un lead_id que no es UUID", async () => {
    asRole("Admin");
    const { PATCH } = await import("@/app/api/email/threads/[id]/route");
    const res = await PATCH(
      jsonRequest(
        "http://localhost/api/email/threads/ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
        "PATCH",
        { lead_id: "not-a-uuid" },
      ),
      {
        params: Promise.resolve({
          id: "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
        }),
      },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "lead_id no es un UUID" });
  });
});

describe("GET /api/team", () => {
  it("Seller y Viewer reciben 403 y no usa service_role", async () => {
    const { GET } = await import("@/app/api/team/route");
    for (const role of ["Seller", "Viewer"] as const) {
      asRole(role);
      await expectForbidden(await GET());
    }
    expect(adminClient).not.toHaveBeenCalled();
  });

  it("Admin lista el equipo", async () => {
    asRole("Admin");
    const { GET } = await import("@/app/api/team/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      members: [
        { id: "admin-1", email: "admin@b.c", role: "Admin", companyMailbox: null },
      ],
    });
    expect(adminClient).toHaveBeenCalledOnce();
  });

  it("Admin asigna Seller a otra cuenta", async () => {
    asRole("Admin");
    const { PATCH } = await import("@/app/api/team/route");
    const res = await PATCH(
      jsonRequest("http://localhost/api/team", "PATCH", {
        id: "11111111-1111-4111-8111-111111111111",
        role: "Seller",
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      member: {
        id: "11111111-1111-4111-8111-111111111111",
        role: "Seller",
      },
    });
  });

  it("Admin recibe 429 al superar el cupo de cambios de rol", async () => {
    asRole("Admin");
    const { PATCH } = await import("@/app/api/team/route");
    const send = () =>
      PATCH(
        jsonRequest("http://localhost/api/team", "PATCH", {
          id: "11111111-1111-4111-8111-111111111111",
          role: "Viewer",
        }),
      );
    for (let i = 0; i < 20; i++) {
      expect((await send()).status).toBe(200);
    }
    expect((await send()).status).toBe(429);
  });

  it("Seller no asigna roles", async () => {
    asRole("Seller");
    const { PATCH } = await import("@/app/api/team/route");
    await expectForbidden(
      await PATCH(
        jsonRequest("http://localhost/api/team", "PATCH", {
          id: "11111111-1111-4111-8111-111111111111",
          role: "Admin",
        }),
      ),
    );
  });

  it("Viewer no asigna roles", async () => {
    asRole("Viewer");
    const { PATCH } = await import("@/app/api/team/route");
    await expectForbidden(
      await PATCH(
        jsonRequest("http://localhost/api/team", "PATCH", {
          id: "11111111-1111-4111-8111-111111111111",
          role: "Admin",
        }),
      ),
    );
    expect(adminClient).not.toHaveBeenCalled();
  });
});

describe("GET /api/session", () => {
  it("devuelve el rol del usuario autenticado", async () => {
    asRole("Viewer");
    const { GET } = await import("@/app/api/session/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: "viewer",
      role: "Viewer",
    });
  });
});
