import type {
  BookingFormat,
  BookingKind,
  EventLocale,
  EventSource,
  EventStatus,
  EventType,
} from "@/lib/domain/event";

export interface EventRecord {
  id: string;
  leadId: string | null;
  type: EventType;
  status: EventStatus;
  title: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  meetingUrl: string | null;
  outcomeNote: string | null;
  bookingKind: BookingKind | null;
  bookingFormat: BookingFormat | null;
  bookingNotes: string | null;
  source: EventSource;
  locale: EventLocale;
  reminderSentAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  attendeeIds: string[];
}

export interface EventInsert {
  leadId: string | null;
  type: EventType;
  title: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  meetingUrl: string | null;
  createdBy: string;
}

export type EventPatch = Partial<
  Pick<
    EventRecord,
    "type" | "status" | "title" | "startsAt" | "endsAt" | "meetingUrl" | "outcomeNote" | "reminderSentAt"
  >
>;

export interface LeadRef {
  id: string;
  responsibleId: string | null;
  companyName: string;
  archived: boolean;
}

export interface FollowUpRow extends LeadRef {
  nextFollowUp: string;
}

/**
 * Acceso a datos del calendario. Las lecturas y escrituras "de sesión" van
 * con el cliente del usuario (RLS); las marcadas `Privileged` usan service
 * role y solo las llama el servicio para tareas internas acotadas.
 */
export interface EventStore {
  getEvent(id: string): Promise<EventRecord | null>;
  listEvents(range: {
    from: string;
    to: string;
    leadId?: string;
  }): Promise<EventRecord[]>;
  insertEvent(row: EventInsert): Promise<EventRecord>;
  /** Con `expectedStatus` el UPDATE es condicional (null si ya no coincide). */
  updateEvent(
    id: string,
    patch: EventPatch,
    guard?: { expectedStatus: EventRecord["status"] },
  ): Promise<EventRecord | null>;
  deleteEvent(id: string): Promise<boolean>;
  addAttendees(eventId: string, userIds: readonly string[]): Promise<void>;
  removeAttendees(eventId: string, userIds: readonly string[]): Promise<void>;
  getLead(id: string): Promise<LeadRef | null>;
  listFollowUps(range: { fromDate: string; toDate: string }): Promise<FollowUpRow[]>;
  appendLeadActivity(leadId: string, type: string, message: string): Promise<void>;

  getProfileRoles(ids: readonly string[]): Promise<Record<string, string | null>>;
  listAssignableProfiles(): Promise<Array<{ id: string; role: string }>>;
  getUserLabels(ids: readonly string[]): Promise<Record<string, string>>;
  listEventsByLeadPrivileged(leadId: string): Promise<EventRecord[]>;
  removeAttendeesPrivileged(eventId: string, userIds: readonly string[]): Promise<void>;
}

export type { ClientEmailKind } from "@/lib/email/booking-confirmation-email";

export type ConfirmationSkipReason = "no_email" | "demo" | "not_allowed";

/** Resultado del correo de confirmación al aprobar una cita web. */
export type ConfirmationOutcome =
  | { status: "sent" }
  | { status: "skipped"; reason: ConfirmationSkipReason }
  | { status: "failed"; reason: string };

export interface ApprovalConfirmationInput {
  event: EventRecord;
  actor: { id: string; role: string };
}
