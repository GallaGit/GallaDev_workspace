import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { setAttendees } from "@/lib/events/event-service";
import {
  BAD_JSON,
  EVENT_WRITE_ROLES,
  badJsonResponse,
  eventRouteContext,
  readJson,
  resultResponse,
} from "@/lib/events/route-helpers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** PUT /api/events/:id/attendees — reemplaza asistentes: `{ userIds: [...] }`. */
export const PUT = withJsonErrors("events.attendees", async (request: Request, ctx: Ctx) => {
  const rc = await eventRouteContext(EVENT_WRITE_ROLES);
  if (rc instanceof NextResponse) return rc;
  const body = await readJson(request);
  if (body === BAD_JSON) return badJsonResponse();
  const { id } = await ctx.params;
  const result = await setAttendees(rc.deps, rc.session, id, body);
  return resultResponse(result.ok ? { ok: true, data: { event: result.data } } : result);
});
