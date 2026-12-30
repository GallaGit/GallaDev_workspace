import { z } from "zod";
import type { AppRole } from "@/lib/auth";
import { parseHttpsMeetingUrl } from "@/lib/email/booking-confirmation-email";

export const EVENT_TYPES = ["call", "meeting", "other"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_STATUSES = ["pending", "scheduled", "done", "canceled", "no_show"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const BOOKING_KINDS = ["call", "follow_up", "other"] as const;
export type BookingKind = (typeof BOOKING_KINDS)[number];

export const BOOKING_FORMATS = ["video", "audio", "other"] as const;
export type BookingFormat = (typeof BOOKING_FORMATS)[number];

export const EVENT_LOCALES = ["es", "en"] as const;
export type EventLocale = (typeof EVENT_LOCALES)[number];

export const EVENT_SOURCES = ["workspace", "landing"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export const BOOKING_NOTES_MAX = 250;

export const EVENT_DEFAULT_TIMEZONE = "Europe/Madrid";

/** `Dev` está propuesto (spec de Proyectos/Issues) y aún no existe en `AppRole`. */
export type EventRole = AppRole | "Dev";

export interface EventActor {
  id: string;
  role: EventRole;
}

export interface EventAccessTarget {
  /** null = reunión interna sin lead. */
  leadId: string | null;
  /** `leads.responsable` del lead del evento (null si no hay lead o no tiene responsable). */
  leadResponsibleId: string | null;
  createdBy: string;
  attendeeIds: readonly string[];
}

function ownsLead(actor: EventActor, target: EventAccessTarget): boolean {
  return (
    actor.role === "Seller" &&
    target.leadId !== null &&
    target.leadResponsibleId === actor.id
  );
}

/** Misma regla que `events_select` en RLS. */
export function canReadEvent(actor: EventActor, target: EventAccessTarget): boolean {
  if (actor.role === "Admin") return true;
  if (target.leadId !== null) {
    return actor.role === "Viewer" || ownsLead(actor, target);
  }
  return (
    actor.role === "Seller" &&
    (target.createdBy === actor.id || target.attendeeIds.includes(actor.id))
  );
}

/** Misma regla que `events_update`/`events_delete` en RLS. Los asistentes no editan. */
export function canWriteEvent(actor: EventActor, target: EventAccessTarget): boolean {
  if (actor.role === "Admin") return true;
  if (actor.role !== "Seller") return false;
  if (target.leadId !== null) return ownsLead(actor, target);
  return target.createdBy === actor.id;
}

/** Misma regla que `events_insert`: el creador siempre es el actor. */
export function canCreateEvent(
  actor: EventActor,
  lead: { id: string; responsibleId: string | null } | null,
): boolean {
  if (actor.role === "Admin") return true;
  if (actor.role !== "Seller") return false;
  return lead === null || lead.responsibleId === actor.id;
}

/**
 * Misma regla que el trigger de `event_attendees`: solo Admin o Seller; con
 * lead, Admin o el Seller responsable. Nunca Viewer ni Dev.
 */
export function canBeAttendee(
  user: EventActor,
  lead: { id: string; responsibleId: string | null } | null,
): boolean {
  if (user.role === "Admin") return true;
  if (user.role !== "Seller") return false;
  return lead === null || lead.responsibleId === user.id;
}

const httpsUrl = z
  .string()
  .max(2000)
  .refine((v) => parseHttpsMeetingUrl(v) !== null, "meetingUrl debe ser https");

const isoDateTime = z.iso.datetime({ offset: true });

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "zona horaria IANA no válida");

const eventFields = {
  leadId: z.uuid().nullable().default(null),
  type: z.enum(EVENT_TYPES).default("call"),
  title: z.string().trim().min(1).max(160),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  timezone: timezone.default(EVENT_DEFAULT_TIMEZONE),
  meetingUrl: httpsUrl.nullable().default(null),
  attendeeIds: z.array(z.uuid()).max(50).default([]),
};

function endsAfterStarts(v: { startsAt: string; endsAt: string }): boolean {
  return Date.parse(v.endsAt) >= Date.parse(v.startsAt);
}

export const eventCreateSchema = z
  .object(eventFields)
  .refine(endsAfterStarts, { path: ["endsAt"], message: "endsAt debe ser >= startsAt" });

export type EventCreateInput = z.infer<typeof eventCreateSchema>;

export const eventOutcomeSchema = z.object({
  status: z.enum(EVENT_STATUSES),
  outcomeNote: z.string().trim().max(5000).nullable().default(null),
});

export type EventOutcomeInput = z.infer<typeof eventOutcomeSchema>;

export const eventUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    type: z.enum(EVENT_TYPES),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    meetingUrl: httpsUrl.nullable(),
    status: z.enum(EVENT_STATUSES),
    notifyClient: z.boolean(),
    outcomeNote: z
      .string()
      .trim()
      .max(5000)
      .nullable()
      .transform((v) => (v === "" ? null : v)),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Sin cambios" });

export type EventUpdateInput = z.infer<typeof eventUpdateSchema>;

export const eventAttendeesSchema = z.object({
  userIds: z.array(z.uuid()).max(50),
});
