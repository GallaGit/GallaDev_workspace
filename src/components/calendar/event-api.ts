import { readJsonResponse } from "@/lib/http/read-json";
import type {
  AssignableUser,
  CalendarItem,
} from "@/lib/events/event-service";
import type { ConfirmationOutcome, EventRecord } from "@/lib/events/types";
import type { EventStatus, EventType } from "@/lib/domain/event";

export type { AssignableUser, CalendarItem, ConfirmationOutcome, EventRecord };

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function fetchCalendar(params: {
  from: string;
  to: string;
  types?: readonly string[];
  leadId?: string;
}): Promise<CalendarItem[]> {
  const qs = new URLSearchParams({ from: params.from, to: params.to });
  if (params.types && params.types.length > 0) qs.set("types", params.types.join(","));
  if (params.leadId) qs.set("leadId", params.leadId);
  const res = await fetch(`/api/calendar?${qs.toString()}`);
  const data = await readJsonResponse<{ items: CalendarItem[] }>(res, "calendar");
  return data.items;
}

export async function fetchEvent(id: string): Promise<EventRecord> {
  const res = await fetch(`/api/events/${id}`);
  return (await readJsonResponse<{ event: EventRecord }>(res, "event")).event;
}

export interface EventFormPayload {
  leadId: string | null;
  type: EventType;
  title: string;
  startsAt: string;
  endsAt: string;
  meetingUrl: string | null;
}

export async function createEventRequest(body: EventFormPayload): Promise<EventRecord> {
  const res = await fetch("/api/events", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return (await readJsonResponse<{ event: EventRecord }>(res, "create")).event;
}

export interface EventPatchPayload {
  title?: string;
  type?: EventType;
  startsAt?: string;
  endsAt?: string;
  meetingUrl?: string | null;
  status?: EventStatus;
  outcomeNote?: string | null;
  notifyClient?: boolean;
}

export async function patchEventRequest(
  id: string,
  body: EventPatchPayload,
): Promise<{
  event: EventRecord;
  activityRecorded: boolean | null;
  confirmation?: ConfirmationOutcome | null;
}> {
  const res = await fetch(`/api/events/${id}`, {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return readJsonResponse(res, "patch");
}

export async function deleteEventRequest(id: string): Promise<void> {
  const res = await fetch(`/api/events/${id}`, { method: "DELETE" });
  await readJsonResponse(res, "delete");
}

export async function fetchAssignable(id: string): Promise<AssignableUser[]> {
  const res = await fetch(`/api/events/${id}/attendees/assignable`);
  return (await readJsonResponse<{ users: AssignableUser[] }>(res, "assignable")).users;
}

export async function putAttendees(id: string, userIds: string[]): Promise<EventRecord> {
  const res = await fetch(`/api/events/${id}/attendees`, {
    method: "PUT",
    headers: JSON_HEADERS,
    body: JSON.stringify({ userIds }),
  });
  return (await readJsonResponse<{ event: EventRecord }>(res, "attendees")).event;
}

/** Enlace de videollamada por defecto del usuario en sesión (null si no tiene). */
export async function fetchDefaultMeetingUrl(): Promise<string | null> {
  const res = await fetch("/api/profile/meeting-url");
  return (await readJsonResponse<{ url: string | null }>(res, "meeting-url")).url;
}
