import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { deleteEvent, getEvent, updateEvent } from "@/lib/events/event-service";
import {
  BAD_JSON,
  EVENT_READ_ROLES,
  EVENT_WRITE_ROLES,
  badJsonResponse,
  eventRouteContext,
  readJson,
  resultResponse,
} from "@/lib/events/route-helpers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/events/:id — Admin, Seller (lo suyo) y Viewer (solo eventos con lead). */
export const GET = withJsonErrors("events.get", async (_request: Request, ctx: Ctx) => {
  const rc = await eventRouteContext(EVENT_READ_ROLES);
  if (rc instanceof NextResponse) return rc;
  const { id } = await ctx.params;
  const result = await getEvent(rc.deps, rc.session, id);
  return resultResponse(result.ok ? { ok: true, data: { event: result.data } } : result);
});

export const PATCH = withJsonErrors("events.update", async (request: Request, ctx: Ctx) => {
  const rc = await eventRouteContext(EVENT_WRITE_ROLES);
  if (rc instanceof NextResponse) return rc;
  const body = await readJson(request);
  if (body === BAD_JSON) return badJsonResponse();
  const { id } = await ctx.params;
  const result = await updateEvent(rc.deps, rc.session, id, body);
  return resultResponse(
    result.ok
      ? {
          ok: true,
          data: {
            event: result.data.event,
            activityRecorded: result.data.activityRecorded,
            confirmation: result.data.confirmation,
          },
        }
      : result,
  );
});

export const DELETE = withJsonErrors("events.delete", async (_request: Request, ctx: Ctx) => {
  const rc = await eventRouteContext(EVENT_WRITE_ROLES);
  if (rc instanceof NextResponse) return rc;
  const { id } = await ctx.params;
  const result = await deleteEvent(rc.deps, rc.session, id);
  return resultResponse(result.ok ? { ok: true, data: { ok: true } } : result);
});
