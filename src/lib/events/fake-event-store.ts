import type {
  EventInsert,
  EventPatch,
  EventRecord,
  EventStore,
  FollowUpRow,
  LeadRef,
} from "./types";

/** Almacén en memoria para tests del servicio y de las rutas. */
export class FakeEventStore implements EventStore {
  events = new Map<string, EventRecord>();
  leads = new Map<string, LeadRef & { nextFollowUp: string | null }>();
  profiles = new Map<string, string>();
  activities: Array<{ leadId: string; type: string; message: string }> = [];
  failActivity = false;
  private seq = 0;

  addLead(l: Partial<LeadRef> & { id: string; nextFollowUp?: string | null }) {
    this.leads.set(l.id, {
      id: l.id,
      responsibleId: l.responsibleId ?? null,
      companyName: l.companyName ?? `Empresa ${l.id}`,
      archived: l.archived ?? false,
      nextFollowUp: l.nextFollowUp ?? null,
    });
  }

  seedEvent(e: Partial<EventRecord> & { id: string; createdBy: string }): EventRecord {
    const rec: EventRecord = {
      leadId: null,
      type: "call",
      status: "scheduled",
      title: "Evento",
      startsAt: "2026-12-30T09:00:00.000Z",
      endsAt: "2026-12-30T09:30:00.000Z",
      timezone: "Europe/Madrid",
      meetingUrl: null,
      outcomeNote: null,
      bookingKind: null,
      bookingFormat: null,
      bookingNotes: null,
      source: "workspace",
      locale: "es",
      reminderSentAt: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      attendeeIds: [],
      ...e,
    };
    this.events.set(rec.id, rec);
    return rec;
  }

  async getEvent(id: string) {
    return this.events.get(id) ?? null;
  }
  async listEvents(range: { from: string; to: string; leadId?: string }) {
    return [...this.events.values()].filter(
      (e) =>
        e.startsAt < range.to &&
        e.endsAt >= range.from &&
        (!range.leadId || e.leadId === range.leadId),
    );
  }
  async insertEvent(row: EventInsert) {
    const id = `00000000-0000-4000-8000-${String(++this.seq).padStart(12, "0")}`;
    return this.seedEvent({ ...row, id });
  }
  async updateEvent(
    id: string,
    patch: EventPatch,
    guard?: { expectedStatus: EventRecord["status"] },
  ) {
    const cur = this.events.get(id);
    if (!cur) return null;
    if (guard && cur.status !== guard.expectedStatus) return null;
    const next = { ...cur, ...patch };
    this.events.set(id, next);
    return next;
  }
  async deleteEvent(id: string) {
    return this.events.delete(id);
  }
  async addAttendees(id: string, userIds: readonly string[]) {
    const e = this.events.get(id)!;
    e.attendeeIds = [...new Set([...e.attendeeIds, ...userIds])];
  }
  async removeAttendees(id: string, userIds: readonly string[]) {
    const e = this.events.get(id)!;
    e.attendeeIds = e.attendeeIds.filter((u) => !userIds.includes(u));
  }
  async getLead(id: string) {
    return this.leads.get(id) ?? null;
  }
  async listFollowUps(range: { fromDate: string; toDate: string }): Promise<FollowUpRow[]> {
    return [...this.leads.values()]
      .filter(
        (l): l is typeof l & { nextFollowUp: string } =>
          !!l.nextFollowUp && l.nextFollowUp >= range.fromDate && l.nextFollowUp <= range.toDate,
      )
      .map((l) => ({ ...l }));
  }
  async appendLeadActivity(leadId: string, type: string, message: string) {
    if (this.failActivity) throw new Error("boom");
    this.activities.push({ leadId, type, message });
  }
  async getProfileRoles(ids: readonly string[]) {
    const out: Record<string, string | null> = {};
    for (const id of ids) out[id] = this.profiles.get(id) ?? null;
    return out;
  }
  async listAssignableProfiles() {
    return [...this.profiles.entries()]
      .filter(([, role]) => role === "Admin" || role === "Seller")
      .map(([id, role]) => ({ id, role }));
  }
  async getUserLabels(ids: readonly string[]) {
    return Object.fromEntries(ids.map((id) => [id, `${id}@x.test`]));
  }
  async listEventsByLeadPrivileged(leadId: string) {
    return [...this.events.values()].filter((e) => e.leadId === leadId);
  }
  async removeAttendeesPrivileged(id: string, userIds: readonly string[]) {
    return this.removeAttendees(id, userIds);
  }
}
