import { vi } from "vitest";
import type { CalendarItem, EventRecord } from "./event-api";

export const LEAD = "aaaaaaaa-0000-4000-8000-000000000001";
export const ME = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";

export function eventRecord(over: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "eeeeeeee-0000-4000-8000-000000000001",
    leadId: LEAD,
    type: "call",
    status: "scheduled",
    title: "Llamada inicial",
    startsAt: "2026-12-30T09:00:00.000Z",
    endsAt: "2026-12-30T09:30:00.000Z",
    timezone: "Europe/Madrid",
    meetingUrl: "https://meet.example.com/a",
    outcomeNote: null,
    bookingKind: null,
    bookingFormat: null,
    bookingNotes: null,
    source: "workspace",
    locale: "es",
    reminderSentAt: null,
    createdBy: OTHER,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    attendeeIds: [],
    ...over,
  };
}

export function calendarEvent(rec: EventRecord): CalendarItem {
  return {
    kind: "event",
    id: rec.id,
    type: rec.type,
    status: rec.status,
    title: rec.title,
    leadId: rec.leadId,
    startsAt: rec.startsAt,
    endsAt: rec.endsAt,
    allDay: false,
    readOnly: false,
    meetingUrl: rec.meetingUrl,
    mine: true,
  };
}

export const followUp: CalendarItem = {
  kind: "follow_up",
  id: `follow_up:${LEAD}`,
  title: "Asesoría Mediterráneo",
  leadId: LEAD,
  date: "2026-12-31",
  allDay: true,
  readOnly: true,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export interface FetchCall {
  url: string;
  method: string;
  body: unknown;
}

/** fetch simulado: enruta por URL y registra las llamadas. */
export function stubCalendarFetch(opts: {
  items: CalendarItem[];
  events?: EventRecord[];
  assignable?: unknown[];
  defaultMeetingUrl?: string | null;
  confirmation?: unknown;
}) {
  const calls: FetchCall[] = [];
  const events = new Map((opts.events ?? []).map((e) => [e.id, e]));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      if (url === "/api/profile/meeting-url") return json({ url: opts.defaultMeetingUrl ?? null });
      if (url.startsWith("/api/calendar")) return json({ items: opts.items });
      if (url.endsWith("/attendees/assignable")) return json({ users: opts.assignable ?? [] });
      if (url.endsWith("/attendees") && method === "PUT") {
        const id = url.split("/")[3];
        const rec = { ...events.get(id)!, attendeeIds: body.userIds };
        return json({ event: rec });
      }
      if (url === "/api/events" && method === "POST") {
        return json({ event: eventRecord({ ...body, id: "eeeeeeee-0000-4000-8000-0000000000ff", createdBy: ME, attendeeIds: [] }) }, 201);
      }
      const m = /^\/api\/events\/([^/]+)$/.exec(url);
      if (m) {
        const rec = events.get(m[1]);
        if (!rec) return json({ error: "no" }, 404);
        if (method === "GET") return json({ event: rec });
        if (method === "PATCH") {
          const next = { ...rec, ...body };
          events.set(rec.id, next);
          return json({ event: next, activityRecorded: body.status === "done" && rec.leadId ? true : null, confirmation: opts.confirmation ?? null });
        }
        if (method === "DELETE") return json({ ok: true });
      }
      return json({ error: "unexpected" }, 500);
    }),
  );
  return calls;
}
