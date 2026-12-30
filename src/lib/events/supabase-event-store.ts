import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { BookingFormat, BookingKind, EventLocale, EventSource, EventStatus, EventType } from "@/lib/domain/event";
import type {
  EventInsert,
  EventPatch,
  EventRecord,
  EventStore,
  FollowUpRow,
  LeadRef,
} from "./types";

const EVENT_COLUMNS =
  "id,lead_id,type,status,title,starts_at,ends_at,timezone,meeting_url,outcome_note,booking_kind,booking_format,booking_notes,source,locale,reminder_sent_at,created_by,created_at,updated_at,event_attendees(user_id)";

interface EventRow {
  id: string;
  lead_id: string | null;
  type: EventType;
  status: EventStatus;
  title: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  meeting_url: string | null;
  outcome_note: string | null;
  booking_kind: BookingKind | null;
  booking_format: BookingFormat | null;
  booking_notes: string | null;
  source: EventSource;
  locale?: EventLocale | null;
  reminder_sent_at?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  event_attendees?: Array<{ user_id: string }> | null;
}

export function mapEventRow(row: EventRow): EventRecord {
  return {
    id: row.id,
    leadId: row.lead_id,
    type: row.type,
    status: row.status,
    title: row.title,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    meetingUrl: row.meeting_url,
    outcomeNote: row.outcome_note,
    bookingKind: row.booking_kind ?? null,
    bookingFormat: row.booking_format ?? null,
    bookingNotes: row.booking_notes ?? null,
    source: row.source ?? "workspace",
    locale: row.locale === "en" ? "en" : "es",
    reminderSentAt: row.reminder_sent_at ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    attendeeIds: (row.event_attendees ?? []).map((a) => a.user_id),
  };
}

function patchToRow(patch: EventPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.type !== undefined) row.type = patch.type;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.startsAt !== undefined) row.starts_at = patch.startsAt;
  if (patch.endsAt !== undefined) row.ends_at = patch.endsAt;
  if (patch.meetingUrl !== undefined) row.meeting_url = patch.meetingUrl;
  if (patch.outcomeNote !== undefined) row.outcome_note = patch.outcomeNote;
  if (patch.reminderSentAt !== undefined) row.reminder_sent_at = patch.reminderSentAt;
  return row;
}

function leadRef(row: {
  id: string;
  responsable: string | null;
  company_name: string | null;
  archived: boolean | null;
}): LeadRef {
  return {
    id: row.id,
    responsibleId: row.responsable,
    companyName: row.company_name ?? "",
    archived: Boolean(row.archived),
  };
}

/**
 * `session` va con el cliente del usuario (RLS). `admin` es service role y
 * solo se usa en los métodos `*Privileged`, en perfiles y en etiquetas.
 */
export class SupabaseEventStore implements EventStore {
  constructor(
    private readonly session: SupabaseClient,
    private readonly admin: () => SupabaseClient,
  ) {}

  async getEvent(id: string): Promise<EventRecord | null> {
    const { data, error } = await this.session
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`events get: ${error.message}`);
    return data ? mapEventRow(data as unknown as EventRow) : null;
  }

  async listEvents(range: {
    from: string;
    to: string;
    leadId?: string;
  }): Promise<EventRecord[]> {
    let query = this.session
      .from("events")
      .select(EVENT_COLUMNS)
      .lt("starts_at", range.to)
      .gte("ends_at", range.from);
    if (range.leadId) query = query.eq("lead_id", range.leadId);
    const { data, error } = await query
      .order("starts_at", { ascending: true })
      .limit(2000);
    if (error) throw new Error(`events list: ${error.message}`);
    return ((data ?? []) as unknown as EventRow[]).map(mapEventRow);
  }

  async insertEvent(row: EventInsert): Promise<EventRecord> {
    const { data, error } = await this.session
      .from("events")
      .insert({
        lead_id: row.leadId,
        type: row.type,
        title: row.title,
        starts_at: row.startsAt,
        ends_at: row.endsAt,
        timezone: row.timezone,
        meeting_url: row.meetingUrl,
        created_by: row.createdBy,
      })
      .select(EVENT_COLUMNS)
      .single();
    if (error) throw new Error(`events insert: ${error.message}`);
    return mapEventRow(data as unknown as EventRow);
  }

  async updateEvent(
    id: string,
    patch: EventPatch,
    guard?: { expectedStatus: EventStatus },
  ): Promise<EventRecord | null> {
    let query = this.session.from("events").update(patchToRow(patch)).eq("id", id);
    if (guard) query = query.eq("status", guard.expectedStatus);
    const { data, error } = await query
      .select(EVENT_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(`events update: ${error.message}`);
    return data ? mapEventRow(data as unknown as EventRow) : null;
  }

  async deleteEvent(id: string): Promise<boolean> {
    const { data, error } = await this.session
      .from("events")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) throw new Error(`events delete: ${error.message}`);
    return (data ?? []).length > 0;
  }

  async addAttendees(eventId: string, userIds: readonly string[]): Promise<void> {
    if (userIds.length === 0) return;
    const { error } = await this.session
      .from("event_attendees")
      .insert(userIds.map((user_id) => ({ event_id: eventId, user_id })));
    if (error) throw new Error(`event_attendees insert: ${error.message}`);
  }

  async removeAttendees(eventId: string, userIds: readonly string[]): Promise<void> {
    if (userIds.length === 0) return;
    const { error } = await this.session
      .from("event_attendees")
      .delete()
      .eq("event_id", eventId)
      .in("user_id", [...userIds]);
    if (error) throw new Error(`event_attendees delete: ${error.message}`);
  }

  async getLead(id: string): Promise<LeadRef | null> {
    const { data, error } = await this.session
      .from("leads")
      .select("id,responsable,company_name,archived")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`leads get: ${error.message}`);
    return data ? leadRef(data) : null;
  }

  async listFollowUps(range: { fromDate: string; toDate: string }): Promise<FollowUpRow[]> {
    const { data, error } = await this.session
      .from("leads")
      .select("id,responsable,company_name,archived,next_follow_up")
      .eq("archived", false)
      .gte("next_follow_up", range.fromDate)
      .lte("next_follow_up", range.toDate)
      .order("next_follow_up", { ascending: true })
      .limit(2000);
    if (error) throw new Error(`leads follow-ups: ${error.message}`);
    return (data ?? []).map((r) => ({
      ...leadRef(r),
      nextFollowUp: String(r.next_follow_up).slice(0, 10),
    }));
  }

  async appendLeadActivity(leadId: string, type: string, message: string): Promise<void> {
    const { error } = await this.session.from("lead_activities").insert({
      lead_id: leadId,
      at: new Date().toISOString(),
      type,
      message: message.slice(0, 2000),
    });
    if (error) throw new Error(`lead_activities insert: ${error.message}`);
  }

  async getProfileRoles(ids: readonly string[]): Promise<Record<string, string | null>> {
    if (ids.length === 0) return {};
    const { data, error } = await this.admin()
      .from("profiles")
      .select("id,role")
      .in("id", [...ids]);
    if (error) throw new Error(`profiles roles: ${error.message}`);
    const out: Record<string, string | null> = {};
    for (const r of data ?? []) out[r.id as string] = (r.role as string | null) ?? null;
    return out;
  }

  async listAssignableProfiles(): Promise<Array<{ id: string; role: string }>> {
    const { data, error } = await this.admin()
      .from("profiles")
      .select("id,role")
      .in("role", ["Admin", "Seller"]);
    if (error) throw new Error(`profiles list: ${error.message}`);
    return (data ?? []) as Array<{ id: string; role: string }>;
  }

  async getUserLabels(ids: readonly string[]): Promise<Record<string, string>> {
    const labels: Record<string, string> = {};
    const sb = this.admin();
    await Promise.all(
      ids.map(async (id) => {
        const { data } = await sb.auth.admin.getUserById(id);
        if (data?.user?.email) labels[id] = data.user.email;
      }),
    );
    return labels;
  }

  async listEventsByLeadPrivileged(leadId: string): Promise<EventRecord[]> {
    const { data, error } = await this.admin()
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("lead_id", leadId);
    if (error) throw new Error(`events by lead: ${error.message}`);
    return ((data ?? []) as unknown as EventRow[]).map(mapEventRow);
  }

  async removeAttendeesPrivileged(eventId: string, userIds: readonly string[]): Promise<void> {
    if (userIds.length === 0) return;
    const { error } = await this.admin()
      .from("event_attendees")
      .delete()
      .eq("event_id", eventId)
      .in("user_id", [...userIds]);
    if (error) throw new Error(`event_attendees cleanup: ${error.message}`);
  }
}
