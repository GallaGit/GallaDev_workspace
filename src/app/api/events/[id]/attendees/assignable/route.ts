import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { listAssignable } from "@/lib/events/event-service";
import {
  EVENT_WRITE_ROLES,
  eventRouteContext,
  resultResponse,
} from "@/lib/events/route-helpers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/events/:id/attendees/assignable — usuarios que pueden ser asistentes. */
export const GET = withJsonErrors("events.assignable", async (_request: Request, ctx: Ctx) => {
  const rc = await eventRouteContext(EVENT_WRITE_ROLES);
  if (rc instanceof NextResponse) return rc;
  const { id } = await ctx.params;
  const result = await listAssignable(rc.deps, rc.session, id);
  return resultResponse(result.ok ? { ok: true, data: { users: result.data } } : result);
});
