import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));
const sendClientEmail = vi.hoisted(() => vi.fn());
vi.mock("./booking-confirmation", () => ({ sendClientEmail }));

import { parseWindowHours, runReminders } from "./reminders";

interface Row {
  id: string;
  lead_id: string | null;
  starts_at: string;
  ends_at: string;
  meeting_url: string | null;
  locale: string;
  reminder_sent_at: string | null;
}

const NOW = new Date("2026-12-29T07:00:00.000Z");
const h = (n: number) => new Date(NOW.getTime() + n * 3_600_000).toISOString();
const row = (id: string, startH: number, over: Partial<Row> = {}): Row => ({
  id,
  lead_id: "lead",
  starts_at: h(startH),
  ends_at: h(startH + 0.5),
  meeting_url: "https://whereby.com/sala",
  locale: "es",
  reminder_sent_at: null,
  ...over,
});

/** Mínimo cliente que respeta los filtros usados por runReminders. */
function fakeAdmin(rows: Row[]) {
  const filters: string[] = [];
  const client = {
    from: () => ({
      select: () => {
        const q = {
          eq: () => q,
          not: () => q,
          is: () => q,
          gt: (_c: string, v: string) => {
            filters.push(`gt:${v}`);
            return q;
          },
          lte: (_c: string, v: string) => {
            filters.push(`lte:${v}`);
            return q;
          },
          order: () => q,
          limit: async () => {
            const gt = filters.find((f) => f.startsWith("gt:"))!.slice(3);
            const lte = filters.find((f) => f.startsWith("lte:"))!.slice(4);
            return {
              data: rows.filter((r) => !r.reminder_sent_at && r.lead_id && r.starts_at > gt && r.starts_at <= lte),
              error: null,
            };
          },
        };
        return q;
      },
      update: (patch: { reminder_sent_at: string | null }) => {
        let id = "";
        let onlyNull = false;
        let onlyValue: string | null = null;
        const u = {
          eq: (c: string, v: string) => {
            if (c === "id") id = v;
            if (c === "reminder_sent_at") onlyValue = v;
            return u;
          },
          is: () => {
            onlyNull = true;
            return u;
          },
          select: async () => apply(true),
          then: (res: (v: unknown) => void) => res(apply(false)),
        };
        function apply(returning: boolean) {
          const r = rows.find((x) => x.id === id);
          if (!r || (onlyNull && r.reminder_sent_at) || (onlyValue !== null && r.reminder_sent_at !== onlyValue)) {
            return { data: [], error: null };
          }
          r.reminder_sent_at = patch.reminder_sent_at;
          return { data: returning ? [{ id }] : null, error: null };
        }
        return u;
      },
    }),
  };
  return () => client as unknown as SupabaseClient;
}

describe("parseWindowHours", () => {
  it("acota a 24–72 y usa 24 por defecto", () => {
    expect(parseWindowHours(null)).toBe(24);
    expect(parseWindowHours("abc")).toBe(24);
    expect(parseWindowHours("48")).toBe(48);
    expect(parseWindowHours("5")).toBe(24);
    expect(parseWindowHours("500")).toBe(72);
  });
});

describe("runReminders", () => {
  it("envía a las citas de (ahora+1h, ahora+ventana] y no a las demás", async () => {
    sendClientEmail.mockReset().mockResolvedValue({ status: "sent" });
    const rows = [row("in", 30), row("soon", 0.5), row("far", 60), row("edge", 48)];
    const res = await runReminders(fakeAdmin(rows), { now: NOW, windowHours: 48 });
    expect(res).toEqual({ considered: 2, sent: 2, skipped: 0, failed: 0 });
    expect(sendClientEmail.mock.calls.map((c) => c[2].eventId).sort()).toEqual(["edge", "in"]);
    expect(sendClientEmail.mock.calls[0][1]).toBe("reminder");
    expect(rows.find((r) => r.id === "in")!.reminder_sent_at).toBe(NOW.toISOString());
  });

  it("es idempotente: una segunda ejecución no vuelve a enviar", async () => {
    sendClientEmail.mockReset().mockResolvedValue({ status: "sent" });
    const rows = [row("a", 30)];
    const admin = fakeAdmin(rows);
    await runReminders(admin, { now: NOW, windowHours: 48 });
    const second = await runReminders(admin, { now: NOW, windowHours: 48 });
    expect(second.considered).toBe(0);
    expect(sendClientEmail).toHaveBeenCalledTimes(1);
  });

  it("si otra ejecución ya reclamó la cita, la salta sin enviar", async () => {
    sendClientEmail.mockReset().mockResolvedValue({ status: "sent" });
    const rows = [row("a", 30)];
    const base = fakeAdmin(rows);
    const racing = () => {
      const c = base();
      const from = c.from.bind(c);
      c.from = ((t: string) => {
        const b = from(t);
        const select = b.select.bind(b);
        b.select = ((...a: Parameters<typeof select>) => {
          const q = select(...a);
          const limit = q.limit.bind(q);
          q.limit = (async (n: number) => {
            const r = await limit(n);
            rows[0].reminder_sent_at = "other-run";
            return r;
          }) as unknown as typeof q.limit;
          return q;
        }) as typeof b.select;
        return b;
      }) as typeof c.from;
      return c;
    };
    const res = await runReminders(racing, { now: NOW, windowHours: 48 });
    expect(res).toMatchObject({ considered: 1, sent: 0, skipped: 1 });
    expect(sendClientEmail).not.toHaveBeenCalled();
  });

  it("libera la reclamación si el envío falla o lanza, y la mantiene sin email", async () => {
    const rows = [row("fail", 30), row("boom", 31), row("noemail", 32), row("demo", 33)];
    sendClientEmail.mockReset().mockImplementation(async (_a, _k, ctx) => {
      if (ctx.eventId === "fail") return { status: "failed", reason: "send-failed" };
      if (ctx.eventId === "boom") throw new Error("x");
      if (ctx.eventId === "noemail") return { status: "skipped", reason: "no_email" };
      return { status: "skipped", reason: "demo" };
    });
    const res = await runReminders(fakeAdmin(rows), { now: NOW, windowHours: 48 });
    expect(res).toEqual({ considered: 4, sent: 0, skipped: 2, failed: 2 });
    const by = Object.fromEntries(rows.map((r) => [r.id, r.reminder_sent_at]));
    expect(by).toEqual({ fail: null, boom: null, noemail: NOW.toISOString(), demo: null });
  });

  it("usa el locale y el enlace de la cita", async () => {
    sendClientEmail.mockReset().mockResolvedValue({ status: "sent" });
    await runReminders(fakeAdmin([row("a", 30, { locale: "en", meeting_url: null })]), { now: NOW, windowHours: 48 });
    expect(sendClientEmail.mock.calls[0][2]).toMatchObject({ locale: "en", meetingUrl: null, leadId: "lead" });
  });
});
