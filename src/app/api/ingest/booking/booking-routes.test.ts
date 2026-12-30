import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "@/lib/rate-limit";

const SECRET = "test-ingest-secret";

const store = vi.hoisted(() => ({
  listBusy: vi.fn(async (): Promise<unknown[]> => []),
  getDefaultAdminId: vi.fn(async (): Promise<string | null> => "admin-1"),
  insertPendingEvent: vi.fn(async (...[]: [Record<string, unknown>]) => ({ id: "evt-1" })),
}));
const repo = vi.hoisted(() => ({
  list: vi.fn(async (): Promise<unknown[]> => []),
  create: vi.fn(async (...[]: [Record<string, unknown>]) => ({ id: "lead-new" })),
  update: vi.fn(async (...[]: [unknown, string, Record<string, unknown>]) => ({ id: "x" })),
}));
const logAudit = vi.hoisted(() => vi.fn(async (...[]: [Record<string, unknown>]) => undefined));
const sendBookingNotification = vi.hoisted(() => vi.fn(async (...[]: [Record<string, unknown>]) => ({ sent: true })));

vi.mock("@/lib/booking/store", () => ({ getBookingStore: () => store }));
vi.mock("@/lib/repository/get-repository", () => ({
  getPrivilegedLeadRepository: () => repo,
  getLeadRepository: () => {
    throw new Error("session repository");
  },
}));
vi.mock("@/lib/audit/log-audit", () => ({
  logAudit,
  AUDIT_SYSTEM_ACTOR: { id: null, email: null, role: null },
}));
vi.mock("@/lib/email/send-booking-email", () => ({ sendBookingNotification }));
const sendClientEmail = vi.hoisted(() =>
  vi.fn(async (...[]: [unknown, string, Record<string, unknown>]): Promise<{ status: string; reason?: string }> => ({ status: "sent" })),
);
vi.mock("@/lib/events/booking-confirmation", () => ({ sendClientEmail }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));

import { GET } from "./availability/route";
import { POST } from "./route";

// Lunes 28/12/2026 08:00 Madrid.
const NOW = new Date("2026-12-28T07:00:00.000Z");

function req(url: string, init: { bearer?: string | null; body?: unknown; method?: string } = {}) {
  const headers = new Headers();
  if (init.bearer !== null) headers.set("Authorization", `Bearer ${init.bearer ?? SECRET}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(`http://localhost${url}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

const valid = {
  name: "Ana Lopez",
  email: "Ana@Example.com",
  company: "Acme",
  kind: "call",
  format: "video",
  duration: 30,
  startsAt: "2026-12-29T10:00:00+01:00",
  notes: "Hablamos de facturación",
  consent: true,
  consentVersion: "2026-12",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("INGEST_SECRET", SECRET);
  resetRateLimits();
  store.listBusy.mockResolvedValue([]);
  store.getDefaultAdminId.mockResolvedValue("admin-1");
  repo.list.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/ingest/booking/availability", () => {
  const url = "/api/ingest/booking/availability?from=2026-12-29&to=2026-12-29&duration=30";

  it("auth: 401 sin bearer o con bearer erróneo, 503 sin secreto", async () => {
    expect((await GET(req(url, { bearer: null }))).status).toBe(401);
    expect((await GET(req(url, { bearer: "nope" }))).status).toBe(401);
    vi.stubEnv("INGEST_SECRET", "");
    expect((await GET(req(url))).status).toBe(503);
    expect(store.listBusy).not.toHaveBeenCalled();
  });

  it("devuelve solo timezone, duration y slots sin datos privados", async () => {
    store.listBusy.mockResolvedValue([
      {
        startsAt: "2026-12-29T08:00:00.000Z",
        endsAt: "2026-12-29T08:30:00.000Z",
        title: "Secreto Acme",
        leadId: "lead-9",
      },
    ]);
    const res = await GET(req(url));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toMatch(/Secreto|lead-9|leadId|title/);
    const body = JSON.parse(text);
    expect(Object.keys(body).sort()).toEqual(["duration", "slots", "timezone"]);
    expect(body.timezone).toBe("Europe/Madrid");
    expect(body.duration).toBe(30);
    expect(body.slots.map((s: { label: string }) => s.label)).not.toContain("09:00");
    expect(body.slots[0]).toMatchObject({ date: "2026-12-29", label: "09:30" });
  });

  it("valida duration, fechas, pasado y rango de 31 días", async () => {
    const bad = [
      "/api/ingest/booking/availability?from=2026-12-29&to=2026-12-29&duration=45",
      "/api/ingest/booking/availability?from=2026-12-29&to=2026-12-29",
      "/api/ingest/booking/availability?from=nope&to=2026-12-29&duration=30",
      "/api/ingest/booking/availability?from=2026-12-20&to=2026-12-29&duration=30",
      "/api/ingest/booking/availability?from=2026-12-29&to=2027-02-15&duration=30",
    ];
    for (const u of bad) expect((await GET(req(u))).status).toBe(400);
  });
});

describe("POST /api/ingest/booking", () => {
  it("auth: 401 y 503", async () => {
    expect((await POST(req("/api/ingest/booking", { body: valid, bearer: null }))).status).toBe(401);
    vi.stubEnv("INGEST_SECRET", "");
    expect((await POST(req("/api/ingest/booking", { body: valid }))).status).toBe(503);
    expect(store.insertPendingEvent).not.toHaveBeenCalled();
  });

  it("lead nuevo: crea lead y evento pending/landing, audita y avisa", async () => {
    const res = await POST(req("/api/ingest/booking", { body: valid }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, id: "evt-1", leadId: "lead-new", leadDeduped: false, status: "pending" });
    expect(repo.create).toHaveBeenCalledOnce();
    expect(repo.create.mock.calls[0][0]).toMatchObject({ email: "ana@example.com", companyName: "Acme" });
    expect(store.insertPendingEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        leadId: "lead-new",
        type: "call",
        startsAt: "2026-12-29T09:00:00.000Z",
        endsAt: "2026-12-29T09:30:00.000Z",
        bookingKind: "call",
        bookingFormat: "video",
        bookingNotes: "Hablamos de facturación",
        createdBy: "admin-1",
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "event.created", entity: "event", entityId: "evt-1", leadId: "lead-new" }),
    );
    expect(sendBookingNotification).toHaveBeenCalledOnce();
  });

  it("lead existente (email sin distinguir mayúsculas): lo asocia y completa teléfono", async () => {
    repo.list.mockResolvedValue([{ id: "lead-7", email: "ANA@example.com", phone: null }]);
    const res = await POST(req("/api/ingest/booking", { body: { ...valid, phone: "+34 600 000 000" } }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ leadId: "lead-7", leadDeduped: true });
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith("lead-7", { phone: "+34 600 000 000" });
    expect(store.insertPendingEvent).toHaveBeenCalledWith(expect.objectContaining({ leadId: "lead-7" }));
  });

  it("lead existente con teléfono no lo pisa; kind other usa type other y subject", async () => {
    repo.list.mockResolvedValue([{ id: "lead-7", email: "ana@example.com", phone: "111111" }]);
    const res = await POST(
      req("/api/ingest/booking", { body: { ...valid, kind: "other", subject: "Presupuesto", phone: "+34600000000" } }),
    );
    expect(res.status).toBe(201);
    expect(repo.update).not.toHaveBeenCalled();
    expect(store.insertPendingEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "other", title: "Presupuesto", bookingKind: "other" }),
    );
  });

  it("follow_up se guarda como type call", async () => {
    await POST(req("/api/ingest/booking", { body: { ...valid, kind: "follow_up" } }));
    expect(store.insertPendingEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "call", bookingKind: "follow_up" }),
    );
  });

  it("409 si el hueco ya está ocupado y no crea nada", async () => {
    store.listBusy.mockResolvedValue([
      { startsAt: "2026-12-29T09:15:00.000Z", endsAt: "2026-12-29T09:45:00.000Z" },
    ]);
    const res = await POST(req("/api/ingest/booking", { body: valid }));
    expect(res.status).toBe(409);
    expect(repo.create).not.toHaveBeenCalled();
    expect(store.insertPendingEvent).not.toHaveBeenCalled();
  });

  it("audio exige teléfono; con teléfono pasa", async () => {
    const no = await POST(req("/api/ingest/booking", { body: { ...valid, format: "audio" } }));
    expect(no.status).toBe(400);
    expect((await no.json()).fieldErrors.phone).toBeTruthy();
    const ok = await POST(
      req("/api/ingest/booking", { body: { ...valid, format: "audio", phone: "600123123" } }),
    );
    expect(ok.status).toBe(201);
  });

  it("notes <= 250 y subject <= 120", async () => {
    const edge = await POST(req("/api/ingest/booking", { body: { ...valid, notes: "x".repeat(250) } }));
    expect(edge.status).toBe(201);
    const long = await POST(req("/api/ingest/booking", { body: { ...valid, notes: "x".repeat(251) } }));
    expect(long.status).toBe(400);
    const subj = await POST(
      req("/api/ingest/booking", { body: { ...valid, kind: "other", subject: "s".repeat(121) } }),
    );
    expect(subj.status).toBe(400);
  });

  it("rechaza consent distinto de true, duración inválida, kind/format inválidos", async () => {
    for (const patch of [
      { consent: false },
      { consent: undefined },
      { consentVersion: "" },
      { duration: 45 },
      { kind: "meeting" },
      { format: "in_person" },
      { email: "no-email" },
    ]) {
      const res = await POST(req("/api/ingest/booking", { body: { ...valid, ...patch } }));
      expect(res.status, JSON.stringify(patch)).toBe(400);
    }
    expect(store.insertPendingEvent).not.toHaveBeenCalled();
  });

  it("rechaza fuera de horario, pausa, fin de semana y antelación < 2 h", async () => {
    for (const startsAt of [
      "2026-12-29T14:00:00+01:00",
      "2026-12-29T15:00:00+01:00",
      "2026-12-29T08:30:00+01:00",
      "2026-12-26T10:00:00+01:00",
      "2026-12-28T09:30:00+01:00", // hoy, a 1,5 h
    ]) {
      const res = await POST(req("/api/ingest/booking", { body: { ...valid, startsAt } }));
      expect(res.status, startsAt).toBe(400);
    }
  });

  it("el email es fail-open", async () => {
    sendBookingNotification.mockRejectedValueOnce(new Error("resend down"));
    const res = await POST(req("/api/ingest/booking", { body: valid }));
    expect(res.status).toBe(201);
  });

  it("503 si no hay Admin por defecto", async () => {
    store.getDefaultAdminId.mockResolvedValue(null);
    const res = await POST(req("/api/ingest/booking", { body: valid }));
    expect(res.status).toBe(503);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("JSON inválido 400", async () => {
    const r = new Request("http://localhost/api/ingest/booking", {
      method: "POST",
      headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
      body: "{no",
    });
    expect((await POST(r)).status).toBe(400);
  });
});

describe("POST /api/ingest/booking: acuse al cliente y locale", () => {
  it("envía el acuse con el email y las horas de la reserva, en español por defecto", async () => {
    const res = await POST(req("/api/ingest/booking", { body: valid }));
    expect(res.status).toBe(201);
    expect(sendClientEmail).toHaveBeenCalledTimes(1);
    const [, kind, ctx] = sendClientEmail.mock.calls[0];
    expect(kind).toBe("ack");
    expect(ctx).toMatchObject({
      eventId: "evt-1",
      leadId: "lead-new",
      to: "ana@example.com",
      locale: "es",
      meetingUrl: null,
      startsAt: "2026-12-29T09:00:00.000Z",
      endsAt: "2026-12-29T09:30:00.000Z",
    });
    expect(store.insertPendingEvent.mock.calls[0][0]).toMatchObject({ locale: "es" });
  });

  it("locale en se guarda y se usa; valores desconocidos o campos extra no rechazan", async () => {
    const en = await POST(req("/api/ingest/booking", { body: { ...valid, locale: "EN" } }));
    expect(en.status).toBe(201);
    expect(store.insertPendingEvent.mock.calls[0][0]).toMatchObject({ locale: "en" });
    expect(sendClientEmail.mock.calls[0][2]).toMatchObject({ locale: "en" });

    for (const extra of [{ locale: "fr" }, { locale: 5 }, { locale: null }, { campoNuevo: "x" }]) {
      store.listBusy.mockResolvedValue([]);
      const res = await POST(req("/api/ingest/booking", { body: { ...valid, ...extra } }));
      expect(res.status).toBe(201);
    }
    expect(store.insertPendingEvent.mock.calls.slice(1).every((c) => c[0].locale === "es")).toBe(true);
  });

  it("fail-open: si el acuse falla o lanza, la reserva sigue siendo 201", async () => {
    sendClientEmail.mockResolvedValueOnce({ status: "failed", reason: "send-failed" });
    expect((await POST(req("/api/ingest/booking", { body: valid }))).status).toBe(201);
    sendClientEmail.mockRejectedValueOnce(new Error("boom"));
    expect((await POST(req("/api/ingest/booking", { body: valid }))).status).toBe(201);
  });

  it("no hay acuse si la reserva se rechaza", async () => {
    store.listBusy.mockResolvedValue([{ startsAt: "2026-12-29T09:00:00.000Z", endsAt: "2026-12-29T09:30:00.000Z" }]);
    expect((await POST(req("/api/ingest/booking", { body: valid }))).status).toBe(409);
    expect(sendClientEmail).not.toHaveBeenCalled();
  });

  it("el aviso interno recibe fecha ISO y enlace, sin ids de lead", async () => {
    await POST(req("/api/ingest/booking", { body: valid }));
    const p = sendBookingNotification.mock.calls[0][0];
    expect(p).toMatchObject({ eventId: "evt-1", startsAt: "2026-12-29T09:00:00.000Z", madridDate: "2026-12-29" });
    expect(p).not.toHaveProperty("leadId");
  });
});
