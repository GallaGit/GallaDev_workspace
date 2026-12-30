import type { AppRole } from "@/lib/auth";
import {
  EVENT_DEFAULT_TIMEZONE,
  canBeAttendee,
  canCreateEvent,
  canReadEvent,
  canWriteEvent,
  eventAttendeesSchema,
  eventCreateSchema,
  eventUpdateSchema,
  type EventAccessTarget,
  type EventActor,
  type EventType,
} from "@/lib/domain/event";
import type { AuditAction, AuditDiff } from "@/lib/audit/audit-diff";
import type {
  ApprovalConfirmationInput,
  ConfirmationOutcome,
  EventPatch,
  EventRecord,
  EventStore,
  LeadRef,
} from "./types";

export interface EventActorSession {
  id: string;
  email: string | null;
  role: AppRole;
}

export interface EventAuditEntry {
  action: AuditAction;
  entityId: string;
  /** Solo para eventos con lead: así lo ve el Seller del lead. Sin lead, solo Admin. */
  leadId: string | null;
  diff: AuditDiff;
}

export interface EventDeps {
  store: EventStore;
  audit: (entry: EventAuditEntry) => Promise<void>;
  /** Correo al cliente al aprobar una cita pendiente. Sin él no se envía nada. */
  confirmApproval?: (input: ApprovalConfirmationInput) => Promise<ConfirmationOutcome>;
  /** Correo al cliente al cancelar o reprogramar una cita web ya programada. */
  notifyClient?: (
    kind: "rescheduled" | "canceled",
    input: ApprovalConfirmationInput,
  ) => Promise<ConfirmationOutcome>;
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string; code: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RANGE_DAYS = 366;
const CALENDAR_TYPES = ["call", "meeting", "other", "follow_up"] as const;

function fail(
  status: 400 | 403 | 404 | 409,
  error: string,
  code: string,
): Result<never> {
  return { ok: false, status, error, code };
}

const NOT_FOUND = () => fail(404, "Evento no encontrado", "not_found");
const FORBIDDEN = () =>
  fail(403, "No tienes permiso para realizar esta acción", "forbidden");

function toActor(session: EventActorSession): EventActor {
  return { id: session.id, role: session.role };
}

function targetOf(event: EventRecord, lead: LeadRef | null): EventAccessTarget {
  return {
    leadId: event.leadId,
    leadResponsibleId: lead?.responsibleId ?? null,
    createdBy: event.createdBy,
    attendeeIds: event.attendeeIds,
  };
}

async function loadReadable(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
): Promise<{ event: EventRecord; lead: LeadRef | null } | null> {
  if (!UUID_RE.test(id)) return null;
  const event = await deps.store.getEvent(id);
  if (!event) return null;
  const lead = event.leadId ? await deps.store.getLead(event.leadId) : null;
  if (event.leadId && !lead) return null;
  if (!canReadEvent(toActor(session), targetOf(event, lead))) return null;
  return { event, lead };
}

function zodMessage(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "body");
    fieldErrors[key] ??= issue.message;
  }
  return Object.entries(fieldErrors)
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ");
}

/** Valida cada asistente con la misma regla que el trigger de la migración. */
async function validateAttendees(
  deps: EventDeps,
  userIds: readonly string[],
  lead: LeadRef | null,
): Promise<Result<null>> {
  if (userIds.length === 0) return { ok: true, data: null };
  const roles = await deps.store.getProfileRoles(userIds);
  const leadRef = lead ? { id: lead.id, responsibleId: lead.responsibleId } : null;
  for (const id of userIds) {
    const role = roles[id] as EventActor["role"] | null | undefined;
    if (!role || !canBeAttendee({ id, role }, leadRef)) {
      return fail(
        400,
        "Todos los asistentes deben ser Admin o Seller con acceso al lead",
        "invalid_attendee",
      );
    }
  }
  return { ok: true, data: null };
}

export async function createEvent(
  deps: EventDeps,
  session: EventActorSession,
  body: unknown,
): Promise<Result<EventRecord>> {
  const parsed = eventCreateSchema.safeParse(body);
  if (!parsed.success) return fail(400, zodMessage(parsed.error), "invalid_body");
  const input = parsed.data;
  if (input.timezone !== EVENT_DEFAULT_TIMEZONE) {
    return fail(400, `timezone: solo ${EVENT_DEFAULT_TIMEZONE} en v1`, "invalid_body");
  }
  if (!UUID_RE.test(session.id)) {
    return fail(400, "Los eventos requieren una sesión de usuario real", "invalid_session");
  }

  let lead: LeadRef | null = null;
  if (input.leadId) {
    lead = await deps.store.getLead(input.leadId);
    if (!lead) return fail(404, "Lead no encontrado", "lead_not_found");
  }
  if (
    !canCreateEvent(
      toActor(session),
      lead ? { id: lead.id, responsibleId: lead.responsibleId } : null,
    )
  ) {
    return FORBIDDEN();
  }

  const attendeeIds = [...new Set(input.attendeeIds)];
  const valid = await validateAttendees(deps, attendeeIds, lead);
  if (!valid.ok) return valid;

  const created = await deps.store.insertEvent({
    leadId: input.leadId,
    type: input.type,
    title: input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    timezone: EVENT_DEFAULT_TIMEZONE,
    meetingUrl: input.meetingUrl,
    createdBy: session.id,
  });
  if (attendeeIds.length > 0) {
    try {
      await deps.store.addAttendees(created.id, attendeeIds);
    } catch (e) {
      await deps.store.deleteEvent(created.id).catch(() => undefined);
      throw e;
    }
  }
  const event = { ...created, attendeeIds };

  await deps.audit({
    action: "event.created",
    entityId: event.id,
    leadId: event.leadId,
    diff: { fields: [], meta: { type: event.type, attendees: attendeeIds.length } },
  });
  return { ok: true, data: event };
}

export async function getEvent(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
): Promise<Result<EventRecord>> {
  const found = await loadReadable(deps, session, id);
  return found ? { ok: true, data: found.event } : NOT_FOUND();
}

export interface UpdateOutcome {
  event: EventRecord;
  activityRecorded: boolean | null;
  /** null salvo en la transición pending → scheduled. */
  confirmation: ConfirmationOutcome | null;
}

export async function updateEvent(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
  body: unknown,
): Promise<Result<UpdateOutcome>> {
  const found = await loadReadable(deps, session, id);
  if (!found) return NOT_FOUND();
  const { event, lead } = found;
  if (!canWriteEvent(toActor(session), targetOf(event, lead))) return FORBIDDEN();

  const parsed = eventUpdateSchema.safeParse(body);
  if (!parsed.success) return fail(400, zodMessage(parsed.error), "invalid_body");
  const { notifyClient, ...rest } = parsed.data;
  const patch: EventPatch = { ...rest };
  const auditedFields = Object.keys(rest).sort();
  if (Object.keys(patch).length === 0) return fail(400, "Sin cambios", "invalid_body");

  const startsAt = patch.startsAt ?? event.startsAt;
  const endsAt = patch.endsAt ?? event.endsAt;
  if (Date.parse(endsAt) < Date.parse(startsAt)) {
    return fail(400, "endsAt: endsAt debe ser >= startsAt", "invalid_body");
  }

  // Solo la petición que gana el UPDATE condicional aprueba (y envía el correo).
  const approving = event.status === "pending" && patch.status === "scheduled";
  const canceling = event.status === "scheduled" && patch.status === "canceled";
  const timeChanged =
    (patch.startsAt !== undefined && Date.parse(patch.startsAt) !== Date.parse(event.startsAt)) ||
    (patch.endsAt !== undefined && Date.parse(patch.endsAt) !== Date.parse(event.endsAt));
  const startChanged =
    patch.startsAt !== undefined && Date.parse(patch.startsAt) !== Date.parse(event.startsAt);
  const rescheduling =
    event.status === "scheduled" &&
    timeChanged &&
    (patch.status === undefined || patch.status === "scheduled");
  // El recordatorio de ~24 h se vuelve a armar si cambia el inicio.
  if (startChanged) patch.reminderSentAt = null;
  const guard = approving
    ? { expectedStatus: "pending" as const }
    : canceling || rescheduling
      ? { expectedStatus: "scheduled" as const }
      : undefined;
  const updated = await deps.store.updateEvent(id, patch, guard);
  if (!updated) {
    if (approving) return fail(409, "La cita ya no está pendiente", "already_decided");
    if (guard) return fail(409, "La cita ya ha cambiado", "status_changed");
    return NOT_FOUND();
  }

  const changes: Record<string, { from: string; to: string }> = {};
  for (const key of ["startsAt", "endsAt", "type", "status"] as const) {
    if (patch[key] !== undefined && patch[key] !== event[key]) {
      changes[key] = { from: event[key], to: patch[key] as string };
    }
  }
  await deps.audit({
    action: "event.updated",
    entityId: id,
    leadId: event.leadId,
    diff: {
      fields: auditedFields,
      ...(Object.keys(changes).length > 0 ? { changes } : {}),
    },
  });

  let activityRecorded: boolean | null = null;
  if (event.leadId && patch.status === "done" && event.status !== "done") {
    const note = updated.outcomeNote ? ` — ${updated.outcomeNote}` : "";
    try {
      await deps.store.appendLeadActivity(
        event.leadId,
        "event_done",
        `Cita hecha: ${updated.title}${note}`.slice(0, 2000),
      );
      activityRecorded = true;
    } catch (e) {
      console.error(
        "[events] lead_activities insert failed:",
        e instanceof Error ? e.message : String(e),
      );
      activityRecorded = false;
    }
  }

  let confirmation: ConfirmationOutcome | null = null;
  if (approving && deps.confirmApproval) {
    try {
      confirmation = await deps.confirmApproval({
        event: updated,
        actor: { id: session.id, role: session.role },
      });
    } catch {
      confirmation = { status: "failed", reason: "exception" };
    }
  }
  if (
    (canceling || rescheduling) &&
    notifyClient === true &&
    event.source === "landing" &&
    event.leadId &&
    deps.notifyClient
  ) {
    try {
      confirmation = await deps.notifyClient(canceling ? "canceled" : "rescheduled", {
        event: updated,
        actor: { id: session.id, role: session.role },
      });
    } catch {
      confirmation = { status: "failed", reason: "exception" };
    }
  }
  return { ok: true, data: { event: updated, activityRecorded, confirmation } };
}

export async function deleteEvent(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
): Promise<Result<null>> {
  const found = await loadReadable(deps, session, id);
  if (!found) return NOT_FOUND();
  const { event, lead } = found;
  if (!canWriteEvent(toActor(session), targetOf(event, lead))) return FORBIDDEN();
  const deleted = await deps.store.deleteEvent(id);
  if (!deleted) return NOT_FOUND();
  await deps.audit({
    action: "event.deleted",
    entityId: id,
    leadId: event.leadId,
    diff: { fields: [], meta: { type: event.type } },
  });
  return { ok: true, data: null };
}

export async function setAttendees(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
  body: unknown,
): Promise<Result<EventRecord>> {
  const found = await loadReadable(deps, session, id);
  if (!found) return NOT_FOUND();
  const { event, lead } = found;
  if (!canWriteEvent(toActor(session), targetOf(event, lead))) return FORBIDDEN();

  const parsed = eventAttendeesSchema.safeParse(body);
  if (!parsed.success) return fail(400, zodMessage(parsed.error), "invalid_body");
  const next = [...new Set(parsed.data.userIds)];
  const added = next.filter((u) => !event.attendeeIds.includes(u));
  const removed = event.attendeeIds.filter((u) => !next.includes(u));

  const valid = await validateAttendees(deps, added, lead);
  if (!valid.ok) return valid;

  if (added.length > 0) await deps.store.addAttendees(id, added);
  if (removed.length > 0) await deps.store.removeAttendees(id, removed);
  if (added.length > 0 || removed.length > 0) {
    await deps.audit({
      action: "event.attendees_changed",
      entityId: id,
      leadId: event.leadId,
      diff: { fields: ["attendees"], meta: { added, removed } },
    });
  }
  return { ok: true, data: { ...event, attendeeIds: next } };
}

export interface AssignableUser {
  id: string;
  role: "Admin" | "Seller";
  /** Correo solo para Admin (como `/api/team`); el resto ve null. */
  label: string | null;
}

export async function listAssignable(
  deps: EventDeps,
  session: EventActorSession,
  id: string,
): Promise<Result<AssignableUser[]>> {
  const found = await loadReadable(deps, session, id);
  if (!found) return NOT_FOUND();
  const { event, lead } = found;
  if (!canWriteEvent(toActor(session), targetOf(event, lead))) return FORBIDDEN();

  const profiles = await deps.store.listAssignableProfiles();
  const leadRef = lead ? { id: lead.id, responsibleId: lead.responsibleId } : null;
  const users = profiles.filter(
    (p) =>
      (p.role === "Admin" || p.role === "Seller") &&
      canBeAttendee({ id: p.id, role: p.role }, leadRef),
  ) as Array<{ id: string; role: "Admin" | "Seller" }>;
  const labels =
    session.role === "Admin"
      ? await deps.store.getUserLabels(users.map((u) => u.id))
      : {};
  return {
    ok: true,
    data: users.map((u) => ({ ...u, label: labels[u.id] ?? null })),
  };
}

// --- Calendario ---------------------------------------------------------

export type CalendarItem =
  | {
      kind: "event";
      id: string;
      type: EventType;
      status: EventRecord["status"];
      title: string;
      leadId: string | null;
      startsAt: string;
      endsAt: string;
      allDay: false;
      readOnly: false;
      meetingUrl: string | null;
      /** Cita propia del usuario en sesión (para avisos): Seller = todo lo visible; Admin = creada, asistida o de su lead. */
      mine: boolean;
    }
  | {
      kind: "follow_up";
      id: string;
      title: string;
      leadId: string;
      date: string;
      allDay: true;
      readOnly: true;
    };

/** Fecha civil (YYYY-MM-DD) de un instante en Europe/Madrid. */
export function madridDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_DEFAULT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export async function getCalendar(
  deps: EventDeps,
  session: EventActorSession,
  query: {
    from: string | null;
    to: string | null;
    types: string | null;
    leadId?: string | null;
  },
): Promise<Result<{ items: CalendarItem[] }>> {
  const from = query.from ? Date.parse(query.from) : NaN;
  const to = query.to ? Date.parse(query.to) : NaN;
  if (
    !query.from ||
    !query.to ||
    Number.isNaN(from) ||
    Number.isNaN(to) ||
    !/^\d{4}-\d{2}-\d{2}T/.test(query.from) ||
    !/^\d{4}-\d{2}-\d{2}T/.test(query.to)
  ) {
    return fail(400, "from y to deben ser fechas ISO con hora y zona", "invalid_range");
  }
  if (to <= from) return fail(400, "to debe ser posterior a from", "invalid_range");
  if (to - from > MAX_RANGE_DAYS * 86_400_000) {
    return fail(400, `El rango máximo es de ${MAX_RANGE_DAYS} días`, "range_too_large");
  }

  if (query.leadId && !UUID_RE.test(query.leadId)) {
    return fail(400, "leadId no válido", "invalid_lead");
  }

  let wanted: Set<string> = new Set(CALENDAR_TYPES);
  if (query.types) {
    const parts = query.types.split(",").map((t) => t.trim()).filter(Boolean);
    if (parts.length === 0 || parts.some((t) => !(CALENDAR_TYPES as readonly string[]).includes(t))) {
      return fail(400, "types no válido", "invalid_types");
    }
    wanted = new Set(parts);
  }

  const actor = toActor(session);
  const items: CalendarItem[] = [];

  if (["call", "meeting", "other"].some((t) => wanted.has(t))) {
    const events = await deps.store.listEvents({
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      ...(query.leadId ? { leadId: query.leadId } : {}),
    });
    const leadIds = [...new Set(events.map((e) => e.leadId).filter((x): x is string => !!x))];
    const leads = new Map<string, LeadRef | null>();
    for (const id of leadIds) leads.set(id, await deps.store.getLead(id));
    for (const e of events) {
      if (!wanted.has(e.type)) continue;
      const lead = e.leadId ? (leads.get(e.leadId) ?? null) : null;
      if (e.leadId && !lead) continue;
      if (!canReadEvent(actor, targetOf(e, lead))) continue;
      items.push({
        kind: "event",
        id: e.id,
        type: e.type,
        status: e.status,
        title: e.title,
        leadId: e.leadId,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        allDay: false,
        readOnly: false,
        meetingUrl: e.meetingUrl,
        mine:
          actor.role !== "Admin" ||
          e.createdBy === actor.id ||
          e.attendeeIds.includes(actor.id) ||
          lead?.responsibleId === actor.id,
      });
    }
  }

  if (wanted.has("follow_up") && !query.leadId) {
    const rows = await deps.store.listFollowUps({
      fromDate: madridDate(new Date(from).toISOString()),
      toDate: madridDate(new Date(to - 1).toISOString()),
    });
    for (const r of rows) {
      if (r.archived) continue;
      const readable =
        actor.role === "Admin" ||
        actor.role === "Viewer" ||
        (actor.role === "Seller" && r.responsibleId === actor.id);
      if (!readable) continue;
      items.push({
        kind: "follow_up",
        id: `follow_up:${r.id}`,
        title: r.companyName,
        leadId: r.id,
        date: r.nextFollowUp,
        allDay: true,
        readOnly: true,
      });
    }
  }

  items.sort((a, b) => {
    const ka = a.kind === "event" ? a.startsAt : `${a.date}T00:00:00`;
    const kb = b.kind === "event" ? b.startsAt : `${b.date}T00:00:00`;
    return ka.localeCompare(kb);
  });
  return { ok: true, data: { items } };
}

// --- Limpieza al cambiar el responsable de un lead ------------------------

/**
 * Tras reasignar un lead, quita de sus eventos a los asistentes que ya no
 * tienen acceso: todo el que no sea Admin ni el nuevo responsable. Cierra la
 * limitación de C1 (los triggers solo validan al insertar).
 */
export async function removeStaleAttendeesForLead(
  deps: EventDeps,
  leadId: string,
  newResponsibleId: string | null,
): Promise<number> {
  const events = await deps.store.listEventsByLeadPrivileged(leadId);
  const candidates = [...new Set(events.flatMap((e) => e.attendeeIds))];
  if (candidates.length === 0) return 0;
  const roles = await deps.store.getProfileRoles(candidates);
  let removedCount = 0;
  for (const event of events) {
    const removed = event.attendeeIds.filter(
      (u) => roles[u] !== "Admin" && u !== newResponsibleId,
    );
    if (removed.length === 0) continue;
    await deps.store.removeAttendeesPrivileged(event.id, removed);
    removedCount += removed.length;
    await deps.audit({
      action: "event.attendees_changed",
      entityId: event.id,
      leadId,
      diff: {
        fields: ["attendees"],
        meta: { added: [], removed, reason: "lead_reassigned" },
      },
    });
  }
  return removedCount;
}
