import { NextResponse } from "next/server";
import { withJsonErrors } from "@/lib/api-handler";
import { getCalendar } from "@/lib/events/event-service";
import {
  EVENT_READ_ROLES,
  eventRouteContext,
  resultResponse,
} from "@/lib/events/route-helpers";

export const dynamic = "force-dynamic";

/**
 * GET /api/calendar?from&to[&types] — eventos del rango más los
 * `next_follow_up` de leads accesibles como avisos de día completo de solo
 * lectura. `from`/`to` son ISO con zona; máximo 366 días. `leadId` limita a los
 * eventos de un lead (sin seguimientos).
 */
export const GET = withJsonErrors("calendar.get", async (request: Request) => {
  const rc = await eventRouteContext(EVENT_READ_ROLES);
  if (rc instanceof NextResponse) return rc;
  const url = new URL(request.url);
  const result = await getCalendar(rc.deps, rc.session, {
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
    types: url.searchParams.get("types"),
    leadId: url.searchParams.get("leadId"),
  });
  return resultResponse(result);
});
