import { NextResponse } from "next/server";
import { guardIngest } from "@/lib/booking/guard";
import {
  BOOKING_TIMEZONE,
  addDaysIso,
  generateSlots,
  isBookingDuration,
  validateRange,
} from "@/lib/booking/availability";
import { getBookingStore } from "@/lib/booking/store";
import { madridToIso } from "@/lib/events/calendar-dates";
import { errorClassOf, logRouteError, requestIdFrom } from "@/lib/route-log";

export const dynamic = "force-dynamic";

const ROUTE = "GET /api/ingest/booking/availability";

/**
 * GET /api/ingest/booking/availability?from=YYYY-MM-DD&to=YYYY-MM-DD&duration=15|30|60
 * Auth bearer INGEST_SECRET. Solo devuelve huecos libres, nunca datos de
 * leads ni de eventos.
 */
export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const denied = await guardIngest(request, {
    route: ROUTE,
    namespace: "ingest:booking-availability",
    max: 60,
    requestId,
  });
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const duration = Number(params.get("duration"));
  if (!isBookingDuration(duration)) {
    return NextResponse.json(
      { ok: false, error: "duration debe ser 15, 30 o 60" },
      { status: 400 },
    );
  }
  const now = new Date();
  const range = validateRange(params.get("from"), params.get("to"), now);
  if (!range.ok) {
    return NextResponse.json({ ok: false, error: range.error }, { status: 400 });
  }

  try {
    const busy = await getBookingStore().listBusy(
      madridToIso(range.from, "00:00"),
      madridToIso(addDaysIso(range.to, 1), "00:00"),
    );
    const slots = generateSlots({ from: range.from, to: range.to, duration, busy, now });
    return NextResponse.json({ timezone: BOOKING_TIMEZONE, duration, slots });
  } catch (e) {
    logRouteError({ route: ROUTE, status: 500, errorClass: errorClassOf(e), requestId });
    return NextResponse.json(
      { ok: false, error: "No se pudo consultar la disponibilidad" },
      { status: 500 },
    );
  }
}
