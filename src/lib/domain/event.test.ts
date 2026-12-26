import { describe, expect, it } from "vitest";
import {
  canBeAttendee,
  canCreateEvent,
  canReadEvent,
  canWriteEvent,
  eventCreateSchema,
  eventOutcomeSchema,
  type EventActor,
  type EventAccessTarget,
} from "./event";

const admin: EventActor = { id: "admin", role: "Admin" };
const seller: EventActor = { id: "s1", role: "Seller" };
const otherSeller: EventActor = { id: "s2", role: "Seller" };
const viewer: EventActor = { id: "v1", role: "Viewer" };
const dev: EventActor = { id: "d1", role: "Dev" };
const all = [admin, seller, otherSeller, viewer, dev];

const withLead: EventAccessTarget = {
  leadId: "lead-1",
  leadResponsibleId: "s1",
  createdBy: "admin",
  attendeeIds: [],
};
const internal: EventAccessTarget = {
  leadId: null,
  leadResponsibleId: null,
  createdBy: "s1",
  attendeeIds: ["s2"],
};
const unassigned: EventAccessTarget = { ...withLead, leadResponsibleId: null };

describe("canReadEvent", () => {
  it("evento con lead: Admin y Viewer leen; Seller solo si es su lead; Dev nunca", () => {
    expect(all.map((a) => canReadEvent(a, withLead))).toEqual([true, true, false, true, false]);
  });
  it("lead sin responsable: solo Admin y Viewer", () => {
    expect(all.map((a) => canReadEvent(a, unassigned))).toEqual([true, false, false, true, false]);
  });
  it("reunión sin lead: Admin, creador y asistentes Seller; nunca Viewer ni Dev", () => {
    expect(all.map((a) => canReadEvent(a, internal))).toEqual([true, true, true, false, false]);
    expect(canReadEvent({ id: "s3", role: "Seller" }, internal)).toBe(false);
  });
  it("un Dev asistente o creador sigue sin acceso", () => {
    const t = { ...internal, createdBy: "d1", attendeeIds: ["d1"] };
    expect(canReadEvent(dev, t)).toBe(false);
  });
});

describe("canWriteEvent", () => {
  it("evento con lead: Admin y Seller responsable; Viewer y Dev no", () => {
    expect(all.map((a) => canWriteEvent(a, withLead))).toEqual([true, true, false, false, false]);
  });
  it("reunión sin lead: Admin y creador Seller; los asistentes no editan", () => {
    expect(all.map((a) => canWriteEvent(a, internal))).toEqual([true, true, false, false, false]);
  });
});

describe("canCreateEvent y canBeAttendee", () => {
  const lead = { id: "lead-1", responsibleId: "s1" };
  it("crear con lead", () => {
    expect(all.map((a) => canCreateEvent(a, lead))).toEqual([true, true, false, false, false]);
  });
  it("crear sin lead: Admin y Seller", () => {
    expect(all.map((a) => canCreateEvent(a, null))).toEqual([true, true, true, false, false]);
  });
  it("asistentes con lead: Admin y Seller responsable", () => {
    expect(all.map((a) => canBeAttendee(a, lead))).toEqual([true, true, false, false, false]);
  });
  it("asistentes sin lead: Admin y Seller, nunca Viewer ni Dev", () => {
    expect(all.map((a) => canBeAttendee(a, null))).toEqual([true, true, true, false, false]);
  });
});

describe("eventCreateSchema", () => {
  const base = {
    title: "  Llamada inicial ",
    startsAt: "2026-12-30T09:00:00Z",
    endsAt: "2026-12-30T09:30:00Z",
  };
  it("aplica valores por defecto", () => {
    const r = eventCreateSchema.parse(base);
    expect(r).toMatchObject({
      title: "Llamada inicial",
      type: "call",
      leadId: null,
      timezone: "Europe/Madrid",
      meetingUrl: null,
      attendeeIds: [],
    });
  });
  it("rechaza fin anterior al inicio, título vacío, tipo, url http y zona inválidas", () => {
    expect(eventCreateSchema.safeParse({ ...base, endsAt: "2026-12-30T08:00:00Z" }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, title: "  " }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, type: "video" }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, meetingUrl: "http://x.com" }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, meetingUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, timezone: "Mars/Base" }).success).toBe(false);
    expect(eventCreateSchema.safeParse({ ...base, startsAt: "mañana" }).success).toBe(false);
  });
  it("acepta enlace https y rechaza título largo", () => {
    expect(eventCreateSchema.safeParse({ ...base, meetingUrl: "https://meet.example.com/a" }).success).toBe(true);
    expect(eventCreateSchema.safeParse({ ...base, title: "x".repeat(161) }).success).toBe(false);
  });
});

describe("eventOutcomeSchema", () => {
  it("acepta pending como estado", () => {
    expect(eventOutcomeSchema.safeParse({ status: "pending" }).success).toBe(true);
  });

  it("valida estado y nota opcional", () => {
    expect(eventOutcomeSchema.parse({ status: "done" })).toEqual({ status: "done", outcomeNote: null });
    expect(eventOutcomeSchema.safeParse({ status: "no_show", outcomeNote: "No contestó" }).success).toBe(true);
    expect(eventOutcomeSchema.safeParse({ status: "unknown" }).success).toBe(false);
  });
});
