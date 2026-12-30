import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEvent,
  deleteEvent,
  getCalendar,
  getEvent,
  listAssignable,
  removeStaleAttendeesForLead,
  setAttendees,
  updateEvent,
  type EventActorSession,
  type EventAuditEntry,
  type EventDeps,
} from "./event-service";
import { FakeEventStore } from "./fake-event-store";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const V = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const L1 = "aaaaaaaa-0000-4000-8000-000000000001";
const L2 = "aaaaaaaa-0000-4000-8000-000000000002";

const admin: EventActorSession = { id: A, email: "a@x.test", role: "Admin" };
const s1: EventActorSession = { id: S1, email: "s1@x.test", role: "Seller" };
const s2: EventActorSession = { id: S2, email: "s2@x.test", role: "Seller" };
const viewer: EventActorSession = { id: V, email: "v@x.test", role: "Viewer" };
// Dev: rol propuesto que no existe en AppRole; el servicio debe negarle todo.
const dev = { id: D, email: "d@x.test", role: "Dev" } as unknown as EventActorSession;

let store: FakeEventStore;
let audits: EventAuditEntry[];
let deps: EventDeps;

const base = {
  title: "Llamada inicial",
  startsAt: "2026-12-30T09:00:00Z",
  endsAt: "2026-12-30T09:30:00Z",
};

beforeEach(() => {
  store = new FakeEventStore();
  audits = [];
  deps = { store, audit: vi.fn(async (e: EventAuditEntry) => void audits.push(e)) };
  store.profiles.set(A, "Admin");
  store.profiles.set(S1, "Seller");
  store.profiles.set(S2, "Seller");
  store.profiles.set(V, "Viewer");
  store.profiles.set(D, "Dev");
  store.addLead({ id: L1, responsibleId: S1, nextFollowUp: "2026-12-30" });
  store.addLead({ id: L2, responsibleId: S2, nextFollowUp: "2026-12-31" });
});

describe("createEvent", () => {
  it("Admin crea en cualquier lead y se audita sin título", async () => {
    const r = await createEvent(deps, admin, { ...base, leadId: L2, attendeeIds: [S2] });
    expect(r.ok && r.data.attendeeIds).toEqual([S2]);
    expect(audits[0]).toMatchObject({ action: "event.created", leadId: L2 });
    expect(JSON.stringify(audits[0])).not.toContain("Llamada inicial");
    expect(audits[0].diff.meta).toEqual({ type: "call", attendees: 1 });
  });

  it("Seller crea en su lead y reuniones internas; no en lead ajeno", async () => {
    expect((await createEvent(deps, s1, { ...base, leadId: L1 })).ok).toBe(true);
    expect((await createEvent(deps, s1, { ...base })).ok).toBe(true);
    const r = await createEvent(deps, s1, { ...base, leadId: L2 });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("Viewer y Dev no crean", async () => {
    expect(await createEvent(deps, viewer, base)).toMatchObject({ ok: false, status: 403 });
    expect(await createEvent(deps, dev, base)).toMatchObject({ ok: false, status: 403 });
  });

  it("rechaza asistentes Viewer/Dev, Seller ajeno al lead y zona distinta", async () => {
    for (const bad of [V, D, S2, "no-uuid"]) {
      const r = await createEvent(deps, admin, { ...base, leadId: L1, attendeeIds: [bad] });
      expect(r.ok).toBe(false);
    }
    const tz = await createEvent(deps, admin, { ...base, timezone: "America/New_York" });
    expect(tz).toMatchObject({ ok: false, status: 400 });
    expect(store.events.size).toBe(0);
  });

  it("interna: asistentes Admin o Seller, nunca Viewer ni Dev", async () => {
    expect((await createEvent(deps, s1, { ...base, attendeeIds: [S2, A] })).ok).toBe(true);
    expect((await createEvent(deps, s1, { ...base, attendeeIds: [V] })).ok).toBe(false);
    expect((await createEvent(deps, s1, { ...base, attendeeIds: [D] })).ok).toBe(false);
    expect(audits.at(-1)?.leadId).toBeNull();
  });

  it("lead inexistente 404 y body inválido 400", async () => {
    expect(await createEvent(deps, admin, { ...base, leadId: "bbbbbbbb-0000-4000-8000-000000000009" })).toMatchObject({ status: 404 });
    expect(await createEvent(deps, admin, { title: "" })).toMatchObject({ status: 400 });
  });
});

describe("lectura y permisos", () => {
  beforeEach(() => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000001", leadId: L1, createdBy: A });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000002", leadId: L2, createdBy: A });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000003", createdBy: S1, attendeeIds: [S2] });
  });

  it("Admin lee todo", async () => {
    for (const id of ["eeeeeeee-0000-4000-8000-000000000001", "eeeeeeee-0000-4000-8000-000000000002", "eeeeeeee-0000-4000-8000-000000000003"]) expect((await getEvent(deps, admin, id)).ok).toBe(true);
  });

  it("Seller solo lo suyo; internas si creó o asiste; otros 404", async () => {
    expect((await getEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000001")).ok).toBe(true);
    expect(await getEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000002")).toMatchObject({ status: 404 });
    expect((await getEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000003")).ok).toBe(true);
    expect((await getEvent(deps, s2, "eeeeeeee-0000-4000-8000-000000000003")).ok).toBe(true);
    expect(await getEvent(deps, s2, "eeeeeeee-0000-4000-8000-000000000001")).toMatchObject({ status: 404 });
  });

  it("Viewer lee con lead y no internas; Dev nada", async () => {
    expect((await getEvent(deps, viewer, "eeeeeeee-0000-4000-8000-000000000001")).ok).toBe(true);
    expect(await getEvent(deps, viewer, "eeeeeeee-0000-4000-8000-000000000003")).toMatchObject({ status: 404 });
    for (const id of ["eeeeeeee-0000-4000-8000-000000000001", "eeeeeeee-0000-4000-8000-000000000003"]) expect(await getEvent(deps, dev, id)).toMatchObject({ status: 404 });
  });

  it("Viewer no escribe (403)", async () => {
    expect(await updateEvent(deps, viewer, "eeeeeeee-0000-4000-8000-000000000001", { title: "x" })).toMatchObject({ status: 403 });
    expect(await deleteEvent(deps, viewer, "eeeeeeee-0000-4000-8000-000000000001")).toMatchObject({ status: 403 });
    expect(await setAttendees(deps, viewer, "eeeeeeee-0000-4000-8000-000000000001", { userIds: [] })).toMatchObject({ status: 403 });
  });

  it("interna: asistente no edita ni borra; creador y Admin sí", async () => {
    expect(await updateEvent(deps, s2, "eeeeeeee-0000-4000-8000-000000000003", { title: "x" })).toMatchObject({ status: 403 });
    expect(await deleteEvent(deps, s2, "eeeeeeee-0000-4000-8000-000000000003")).toMatchObject({ status: 403 });
    expect((await updateEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000003", { title: "y" })).ok).toBe(true);
    expect((await deleteEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000003")).ok).toBe(true);
    expect(audits.map((a) => a.action)).toEqual(["event.updated", "event.deleted"]);
    expect(audits.every((a) => a.leadId === null)).toBe(true);
  });

  it("Seller de otro lead no puede tocarlo (404, sin filtrar existencia)", async () => {
    expect(await updateEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000002", { title: "x" })).toMatchObject({ status: 404 });
    expect(await deleteEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000002")).toMatchObject({ status: 404 });
  });
});

describe("updateEvent", () => {
  beforeEach(() => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000005", leadId: L1, createdBy: A, title: "Reunión comercial" });
  });

  it("valida orden de fechas y campos desconocidos", async () => {
    expect(await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { endsAt: "2026-12-30T08:00:00Z" })).toMatchObject({ status: 400 });
    expect(await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { leadId: L2 })).toMatchObject({ status: 400 });
    expect(await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", {})).toMatchObject({ status: 400 });
  });

  it("audita nombres de campo y cambios de hora/tipo/estado, nunca título", async () => {
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { title: "Secreto", type: "meeting", startsAt: "2026-12-30T08:00:00Z" });
    const a = audits[0];
    expect(a.diff.fields).toEqual(["startsAt", "title", "type"]);
    expect(a.diff.changes?.type).toEqual({ from: "call", to: "meeting" });
    expect(JSON.stringify(a)).not.toContain("Secreto");
  });

  it("done con lead registra lead_activities con nota", async () => {
    const r = await updateEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000005", { status: "done", outcomeNote: "Quiere presupuesto" });
    expect(r.ok && r.data.activityRecorded).toBe(true);
    expect(store.activities).toHaveLength(1);
    expect(store.activities[0]).toMatchObject({ leadId: L1, type: "event_done" });
    expect(store.activities[0].message).toContain("Quiere presupuesto");
  });

  it("done sin nota también registra", async () => {
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "done" });
    expect(store.activities[0].message).toBe("Cita hecha: Reunión comercial");
  });

  it("no duplica si ya estaba done ni en otros estados", async () => {
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "done" });
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "done", outcomeNote: "más" });
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { title: "otro" });
    expect(store.activities).toHaveLength(1);
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "canceled" });
    await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "no_show" });
    expect(store.activities).toHaveLength(1);
  });

  it("reunión interna en done no escribe en lead_activities", async () => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000008", createdBy: S1 });
    const r = await updateEvent(deps, s1, "eeeeeeee-0000-4000-8000-000000000008", { status: "done" });
    expect(r.ok && r.data.activityRecorded).toBeNull();
    expect(store.activities).toHaveLength(0);
  });

  it("si falla la actividad, el evento queda guardado y se avisa", async () => {
    store.failActivity = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await updateEvent(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { status: "done" });
    spy.mockRestore();
    expect(r.ok && r.data.activityRecorded).toBe(false);
    expect(store.events.get("eeeeeeee-0000-4000-8000-000000000005")?.status).toBe("done");
  });
});

describe("setAttendees y asignables", () => {
  beforeEach(() => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000005", leadId: L1, createdBy: A, attendeeIds: [S1] });
  });

  it("añade/quita y audita ids", async () => {
    const r = await setAttendees(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { userIds: [A] });
    expect(r.ok && r.data.attendeeIds).toEqual([A]);
    expect(audits[0]).toMatchObject({ action: "event.attendees_changed", leadId: L1 });
    expect(audits[0].diff.meta).toEqual({ added: [A], removed: [S1] });
  });

  it("rechaza Viewer, Dev y Seller ajeno al lead", async () => {
    for (const bad of [V, D, S2]) {
      expect(await setAttendees(deps, admin, "eeeeeeee-0000-4000-8000-000000000005", { userIds: [bad] })).toMatchObject({ status: 400 });
    }
    expect(audits).toHaveLength(0);
  });

  it("asignables con lead: Admin y Seller del lead; etiqueta solo para Admin", async () => {
    const r = await listAssignable(deps, admin, "eeeeeeee-0000-4000-8000-000000000005");
    expect(r.ok && r.data.map((u) => u.id).sort()).toEqual([A, S1].sort());
    expect(r.ok && r.data[0].label).toBeTruthy();
    const r2 = await listAssignable(deps, s1, "eeeeeeee-0000-4000-8000-000000000005");
    expect(r2.ok && r2.data.every((u) => u.label === null)).toBe(true);
  });

  it("asignables en interna: Admin y todos los Sellers, sin Viewer ni Dev", async () => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000008", createdBy: S1 });
    const r = await listAssignable(deps, s1, "eeeeeeee-0000-4000-8000-000000000008");
    expect(r.ok && r.data.map((u) => u.id).sort()).toEqual([A, S1, S2].sort());
  });
});

describe("getCalendar", () => {
  const q: { from: string; to: string; types: string | null } = {
    from: "2026-12-01T00:00:00+01:00",
    to: "2027-01-01T00:00:00+01:00",
    types: null,
  };

  beforeEach(() => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000001", leadId: L1, createdBy: A, type: "meeting" });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000002", leadId: L2, createdBy: A });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000003", createdBy: S2 });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000004", leadId: L1, createdBy: A, startsAt: "2027-02-01T09:00:00Z", endsAt: "2027-02-01T10:00:00Z" });
  });

  const ids = async (s: EventActorSession, query = q) => {
    const r = await getCalendar(deps, s, query);
    return r.ok ? r.data.items.map((i) => i.id).sort() : r;
  };

  it("Admin: todos los eventos del rango y los seguimientos", async () => {
    expect(await ids(admin)).toEqual([`follow_up:${L1}`, `follow_up:${L2}`, "eeeeeeee-0000-4000-8000-000000000003", "eeeeeeee-0000-4000-8000-000000000001", "eeeeeeee-0000-4000-8000-000000000002"].sort());
  });

  it("Seller: sus eventos, internas propias y solo sus seguimientos", async () => {
    expect(await ids(s1)).toEqual([`follow_up:${L1}`, "eeeeeeee-0000-4000-8000-000000000001"].sort());
    expect(await ids(s2)).toEqual([`follow_up:${L2}`, "eeeeeeee-0000-4000-8000-000000000003", "eeeeeeee-0000-4000-8000-000000000002"].sort());
  });

  it("Viewer: eventos con lead y todos los seguimientos, sin internas", async () => {
    expect(await ids(viewer)).toEqual([`follow_up:${L1}`, `follow_up:${L2}`, "eeeeeeee-0000-4000-8000-000000000001", "eeeeeeee-0000-4000-8000-000000000002"].sort());
  });

  it("Dev no recibe nada", async () => {
    expect(await ids(dev)).toEqual([]);
  });

  it("seguimientos: día completo, solo lectura, con fecha y nombre de lead", async () => {
    const r = await getCalendar(deps, admin, { ...q, types: "follow_up" });
    expect(r.ok && r.data.items).toEqual([
      { kind: "follow_up", id: `follow_up:${L1}`, title: `Empresa ${L1}`, leadId: L1, date: "2026-12-30", allDay: true, readOnly: true },
      { kind: "follow_up", id: `follow_up:${L2}`, title: `Empresa ${L2}`, leadId: L2, date: "2026-12-31", allDay: true, readOnly: true },
    ]);
  });

  it("omite seguimientos de leads archivados y fuera de rango", async () => {
    store.addLead({ id: "aaaaaaaa-0000-4000-8000-000000000003", nextFollowUp: "2026-12-10", archived: true });
    store.addLead({ id: "aaaaaaaa-0000-4000-8000-000000000004", nextFollowUp: "2027-03-01" });
    const r = await getCalendar(deps, admin, { ...q, types: "follow_up" });
    expect(r.ok && r.data.items).toHaveLength(2);
  });

  it("el día to-1 en hora de Madrid cuenta; 1 de enero no", async () => {
    store.addLead({ id: "aaaaaaaa-0000-4000-8000-000000000005", nextFollowUp: "2026-12-31" });
    store.addLead({ id: "aaaaaaaa-0000-4000-8000-000000000006", nextFollowUp: "2027-01-01" });
    const r = await getCalendar(deps, admin, { ...q, types: "follow_up" });
    expect(r.ok && r.data.items.map((i) => (i.kind === "follow_up" ? i.date : ""))).toEqual([
      "2026-12-30", "2026-12-31", "2026-12-31",
    ]);
  });

  it("filtra por tipo", async () => {
    expect(await ids(admin, { ...q, types: "meeting" })).toEqual(["eeeeeeee-0000-4000-8000-000000000001"]);
  });

  it("valida rango, máximo 366 días y tipos", async () => {
    expect(await getCalendar(deps, admin, { from: null, to: null, types: null })).toMatchObject({ status: 400 });
    expect(await getCalendar(deps, admin, { from: "2026-12-01", to: "2026-12-31", types: null })).toMatchObject({ status: 400 });
    expect(await getCalendar(deps, admin, { ...q, to: q.from })).toMatchObject({ status: 400 });
    expect(await getCalendar(deps, admin, { from: "2026-01-01T00:00:00Z", to: "2027-01-03T00:00:00Z", types: null })).toMatchObject({ code: "range_too_large" });
    expect(await getCalendar(deps, admin, { ...q, types: "foo" })).toMatchObject({ status: 400 });
  });
});

describe("removeStaleAttendeesForLead", () => {
  beforeEach(() => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000005", leadId: L1, createdBy: A, attendeeIds: [A, S1, S2] });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000006", leadId: L1, createdBy: A, attendeeIds: [S1] });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000007", leadId: L2, createdBy: A, attendeeIds: [S1, S2] });
  });

  it("al pasar el lead a S2 quita a S1 y conserva Admin y S2", async () => {
    const n = await removeStaleAttendeesForLead(deps, L1, S2);
    expect(n).toBe(2);
    expect(store.events.get("eeeeeeee-0000-4000-8000-000000000005")?.attendeeIds).toEqual([A, S2]);
    expect(store.events.get("eeeeeeee-0000-4000-8000-000000000006")?.attendeeIds).toEqual([]);
    expect(store.events.get("eeeeeeee-0000-4000-8000-000000000007")?.attendeeIds).toEqual([S1, S2]);
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ action: "event.attendees_changed", leadId: L1 });
    expect(audits[0].diff.meta).toMatchObject({ removed: [S1], reason: "lead_reassigned" });
  });

  it("sin responsable quita a todos los Sellers y conserva Admins", async () => {
    await removeStaleAttendeesForLead(deps, L1, null);
    expect(store.events.get("eeeeeeee-0000-4000-8000-000000000005")?.attendeeIds).toEqual([A]);
  });

  it("sin cambios no audita", async () => {
    await removeStaleAttendeesForLead(deps, L2, S1);
    await removeStaleAttendeesForLead(deps, L2, S2);
    expect(audits).toHaveLength(2);
    audits.length = 0;
    await removeStaleAttendeesForLead(deps, "aaaaaaaa-0000-4000-8000-0000000000ff", S1);
    expect(audits).toHaveLength(0);
  });
});

describe("getCalendar leadId", () => {
  const range = { from: "2026-12-01T00:00:00+01:00", to: "2027-01-01T00:00:00+01:00", types: null };

  it("limita a los eventos del lead y omite seguimientos", async () => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-0000000000a1", leadId: L1, createdBy: A });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-0000000000a2", leadId: L2, createdBy: A });
    const r = await getCalendar(deps, admin, { ...range, leadId: L1 });
    expect(r.ok && r.data.items.map((i) => i.id)).toEqual(["eeeeeeee-0000-4000-8000-0000000000a1"]);
  });

  it("leadId no uuid -> 400", async () => {
    expect(await getCalendar(deps, admin, { ...range, leadId: "x" })).toMatchObject({ status: 400 });
  });
});

describe("citas pending (landing)", () => {
  it("el Admin aprueba (scheduled) y rechaza (canceled) una cita pending", async () => {
    const a = "eeeeeeee-0000-4000-8000-0000000000a1";
    const b = "eeeeeeee-0000-4000-8000-0000000000a2";
    store.seedEvent({ id: a, leadId: L1, createdBy: A, status: "pending", source: "landing" });
    store.seedEvent({ id: b, leadId: L1, createdBy: A, status: "pending", source: "landing" });
    const ok = await updateEvent(deps, admin, a, { status: "scheduled" });
    expect(ok.ok && ok.data.event.status).toBe("scheduled");
    const no = await updateEvent(deps, admin, b, { status: "canceled" });
    expect(no.ok && no.data.event.status).toBe("canceled");
    expect(audits.at(-1)?.diff.changes?.status).toEqual({ from: "pending", to: "canceled" });
  });

  it("Viewer no aprueba y el Seller de otro lead no ve la cita", async () => {
    const id = "eeeeeeee-0000-4000-8000-0000000000a3";
    store.seedEvent({ id, leadId: L2, createdBy: A, status: "pending" });
    expect(await updateEvent(deps, viewer, id, { status: "scheduled" })).toMatchObject({ status: 403 });
    expect(await updateEvent(deps, s1, id, { status: "scheduled" })).toMatchObject({ status: 404 });
  });
});

describe("updateEvent: aprobar cita pendiente", () => {
  const E_PENDING = "eeeeeeee-0000-4000-8000-0000000000aa";
  let confirmApproval: ReturnType<typeof vi.fn<NonNullable<EventDeps["confirmApproval"]>>>;

  beforeEach(() => {
    store.seedEvent({ id: E_PENDING, createdBy: A, leadId: L1, status: "pending", source: "landing" });
    confirmApproval = vi.fn<NonNullable<EventDeps["confirmApproval"]>>(async () => ({ status: "sent" }));
    deps = { ...deps, confirmApproval };
  });

  it("guarda el enlace y envía una sola confirmación", async () => {
    const r = await updateEvent(deps, admin, E_PENDING, {
      status: "scheduled",
      meetingUrl: "https://whereby.com/sala",
    });
    expect(r.ok && r.data.event.meetingUrl).toBe("https://whereby.com/sala");
    expect(r.ok && r.data.confirmation).toEqual({ status: "sent" });
    expect(confirmApproval).toHaveBeenCalledTimes(1);
    expect(confirmApproval.mock.calls[0][0].event.meetingUrl).toBe("https://whereby.com/sala");
  });

  it("sin enlace (llamada telefónica) también aprueba y envía", async () => {
    const r = await updateEvent(deps, admin, E_PENDING, { status: "scheduled", meetingUrl: null });
    expect(r.ok && r.data.event.meetingUrl).toBeNull();
    expect(confirmApproval).toHaveBeenCalledTimes(1);
  });

  it("rechaza enlaces no https y no aprueba ni envía", async () => {
    for (const meetingUrl of ["http://x.com", "javascript:alert(1)"]) {
      const r = await updateEvent(deps, admin, E_PENDING, { status: "scheduled", meetingUrl });
      expect(r.ok).toBe(false);
    }
    expect(store.events.get(E_PENDING)?.status).toBe("pending");
    expect(confirmApproval).not.toHaveBeenCalled();
  });

  it("una segunda aprobación ya no es transición: no reenvía", async () => {
    await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    const again = await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    expect(again).toMatchObject({ ok: true, data: { confirmation: null } });
    expect(confirmApproval).toHaveBeenCalledTimes(1);
  });

  it("carrera: si el estado cambió entre lectura y escritura, 409 sin envío", async () => {
    const real = store.updateEvent.bind(store);
    store.updateEvent = async (id, patch, guard) => {
      store.events.get(id)!.status = "scheduled";
      return real(id, patch, guard);
    };
    const r = await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    expect(r).toMatchObject({ ok: false, status: 409, code: "already_decided" });
    expect(confirmApproval).not.toHaveBeenCalled();
  });

  it("otras transiciones y rechazar no envían", async () => {
    await updateEvent(deps, admin, E_PENDING, { status: "canceled" });
    await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    store.events.get(E_PENDING)!.status = "done";
    await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    expect(confirmApproval).not.toHaveBeenCalled();
  });

  it("si el envío falla o lanza, la aprobación se mantiene", async () => {
    confirmApproval.mockResolvedValueOnce({ status: "failed", reason: "send-failed" });
    const r = await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    expect(r).toMatchObject({ ok: true, data: { confirmation: { status: "failed" } } });
    expect(store.events.get(E_PENDING)?.status).toBe("scheduled");

    store.events.get(E_PENDING)!.status = "pending";
    confirmApproval.mockRejectedValueOnce(new Error("boom"));
    const r2 = await updateEvent(deps, admin, E_PENDING, { status: "scheduled" });
    expect(r2).toMatchObject({ ok: true, data: { confirmation: { status: "failed" } } });
    expect(store.events.get(E_PENDING)?.status).toBe("scheduled");
  });

  it("Seller ajeno no aprueba; Viewer tampoco", async () => {
    expect((await updateEvent(deps, s2, E_PENDING, { status: "scheduled" })).ok).toBe(false);
    expect((await updateEvent(deps, viewer, E_PENDING, { status: "scheduled" })).ok).toBe(false);
    expect(confirmApproval).not.toHaveBeenCalled();
  });
});

describe("updateEvent: cancelar y reprogramar con aviso al cliente", () => {
  const E_SCHED = "eeeeeeee-0000-4000-8000-0000000000bb";
  let notifyClient: ReturnType<typeof vi.fn<NonNullable<EventDeps["notifyClient"]>>>;

  beforeEach(() => {
    store.seedEvent({
      id: E_SCHED,
      createdBy: A,
      leadId: L1,
      status: "scheduled",
      source: "landing",
      meetingUrl: "https://whereby.com/sala",
      reminderSentAt: "2026-12-29T07:00:00.000Z",
    });
    notifyClient = vi.fn<NonNullable<EventDeps["notifyClient"]>>(async () => ({ status: "sent" }));
    deps = { ...deps, notifyClient };
  });

  it("cancelar con notifyClient avisa una vez con la cita ya cancelada", async () => {
    const r = await updateEvent(deps, admin, E_SCHED, { status: "canceled", notifyClient: true });
    expect(r).toMatchObject({ ok: true, data: { confirmation: { status: "sent" } } });
    expect(notifyClient).toHaveBeenCalledTimes(1);
    expect(notifyClient.mock.calls[0][0]).toBe("canceled");
    expect(notifyClient.mock.calls[0][1].event.status).toBe("canceled");
    const again = await updateEvent(deps, admin, E_SCHED, { status: "canceled", notifyClient: true });
    expect(again).toMatchObject({ ok: true, data: { confirmation: null } });
    expect(notifyClient).toHaveBeenCalledTimes(1);
  });

  it("sin notifyClient (o false) no envía nada", async () => {
    await updateEvent(deps, admin, E_SCHED, { status: "canceled" });
    store.events.get(E_SCHED)!.status = "scheduled";
    await updateEvent(deps, admin, E_SCHED, { status: "canceled", notifyClient: false });
    expect(notifyClient).not.toHaveBeenCalled();
  });

  it("reprogramar avisa con la nueva hora y rearma el recordatorio", async () => {
    const r = await updateEvent(deps, admin, E_SCHED, {
      startsAt: "2026-12-31T10:00:00Z",
      endsAt: "2026-12-31T10:30:00Z",
      notifyClient: true,
    });
    expect(r.ok && r.data.event.reminderSentAt).toBeNull();
    expect(notifyClient).toHaveBeenCalledTimes(1);
    expect(notifyClient.mock.calls[0][0]).toBe("rescheduled");
    expect(notifyClient.mock.calls[0][1].event.startsAt).toBe("2026-12-31T10:00:00Z");
    expect(audits.at(-1)?.diff.fields).toEqual(["endsAt", "startsAt"]);
  });

  it("reprogramar sin aviso igualmente rearma el recordatorio", async () => {
    const r = await updateEvent(deps, admin, E_SCHED, { startsAt: "2026-12-31T10:00:00Z", endsAt: "2026-12-31T10:30:00Z" });
    expect(r.ok && r.data.event.reminderSentAt).toBeNull();
    expect(notifyClient).not.toHaveBeenCalled();
  });

  it("cambiar solo el título, o la misma hora, no avisa ni toca el recordatorio", async () => {
    const r = await updateEvent(deps, admin, E_SCHED, {
      title: "Otro título",
      startsAt: "2026-12-30T09:00:00.000Z",
      notifyClient: true,
    });
    expect(r.ok && r.data.event.reminderSentAt).toBe("2026-12-29T07:00:00.000Z");
    expect(notifyClient).not.toHaveBeenCalled();
  });

  it("no avisa en reuniones internas, citas del workspace, pendientes ni tras fallos; el cambio se mantiene", async () => {
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-0000000000c1", createdBy: A, leadId: null, status: "scheduled", source: "landing" });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-0000000000c2", createdBy: A, leadId: L1, status: "scheduled", source: "workspace" });
    store.seedEvent({ id: "eeeeeeee-0000-4000-8000-0000000000c3", createdBy: A, leadId: L1, status: "pending", source: "landing" });
    for (const id of ["c1", "c2", "c3"]) {
      await updateEvent(deps, admin, `eeeeeeee-0000-4000-8000-0000000000${id}`, { status: "canceled", notifyClient: true });
    }
    expect(notifyClient).not.toHaveBeenCalled();

    notifyClient.mockRejectedValueOnce(new Error("boom"));
    const r = await updateEvent(deps, admin, E_SCHED, { status: "canceled", notifyClient: true });
    expect(r).toMatchObject({ ok: true, data: { confirmation: { status: "failed" } } });
    expect(store.events.get(E_SCHED)?.status).toBe("canceled");
  });

  it("carrera: si ya no está programada, 409 y sin aviso", async () => {
    const real = store.updateEvent.bind(store);
    store.updateEvent = async (id, patch, guard) => {
      store.events.get(id)!.status = "canceled";
      return real(id, patch, guard);
    };
    const r = await updateEvent(deps, admin, E_SCHED, { status: "canceled", notifyClient: true });
    expect(r).toMatchObject({ ok: false, status: 409, code: "status_changed" });
    expect(notifyClient).not.toHaveBeenCalled();
  });

  it("Seller ajeno no puede (ni avisa)", async () => {
    expect((await updateEvent(deps, s2, E_SCHED, { status: "canceled", notifyClient: true })).ok).toBe(false);
    expect(notifyClient).not.toHaveBeenCalled();
  });
});
