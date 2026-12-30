import { NextResponse } from "next/server";
import { guardIngest } from "@/lib/booking/guard";
import { endsAtFor, hasConflict, meetsMinLead } from "@/lib/booking/availability";
import { bookingSchema } from "@/lib/booking/schema";
import { getBookingStore } from "@/lib/booking/store";
import { AUDIT_SYSTEM_ACTOR, logAudit } from "@/lib/audit/log-audit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendClientEmail } from "@/lib/events/booking-confirmation";
import { sendBookingNotification } from "@/lib/email/send-booking-email";
import { mapIngestToLeadCreate } from "@/lib/ingest/validate-ingest";
import { getPrivilegedLeadRepository } from "@/lib/repository/get-repository";
import { readCappedJson } from "@/lib/rate-limit";
import { madridParts } from "@/lib/events/calendar-dates";
import { errorClassOf, logRouteError, requestIdFrom } from "@/lib/route-log";

export const dynamic = "force-dynamic";

const ROUTE = "POST /api/ingest/booking";
const MAX_BODY_BYTES = 16 * 1024;

const KIND_TITLE = {
  call: "Llamada web",
  follow_up: "Seguimiento web",
  other: "Cita web",
} as const;

/**
 * POST /api/ingest/booking — solicitud de cita desde galladev.com.
 * Auth bearer INGEST_SECRET (igual que /api/ingest/lead). La cita entra como
 * `pending`: solo el Admin la aprueba en GDW.
 */
export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  const denied = await guardIngest(request, {
    route: ROUTE,
    namespace: "ingest:booking",
    max: 30,
    requestId,
  });
  if (denied) return denied;

  const parsed = await readCappedJson(request, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.status === 413 ? "Payload demasiado grande" : "JSON inválido",
      },
      { status: parsed.status },
    );
  }
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }

  const result = bookingSchema.safeParse(parsed.value);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      fieldErrors[String(issue.path[0] ?? "body")] ??= issue.message;
    }
    return NextResponse.json(
      { ok: false, error: "Datos no válidos", fieldErrors },
      { status: 400 },
    );
  }
  const input = result.data;
  if (!meetsMinLead(input.startsAt)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Datos no válidos",
        fieldErrors: { startsAt: "Se requieren al menos 2 horas de antelación" },
      },
      { status: 400 },
    );
  }

  try {
    const startsAt = new Date(input.startsAt).toISOString();
    const endsAt = endsAtFor(startsAt, input.duration);
    const store = getBookingStore();

    const busy = await store.listBusy(startsAt, endsAt);
    if (hasConflict(busy, startsAt, endsAt)) {
      return NextResponse.json(
        { ok: false, error: "El hueco ya no está disponible" },
        { status: 409 },
      );
    }
    const adminId = await store.getDefaultAdminId();
    if (!adminId) {
      logRouteError({ route: ROUTE, status: 503, errorClass: "NoAdmin", requestId });
      return NextResponse.json(
        { ok: false, error: "Citas no configuradas" },
        { status: 503 },
      );
    }

    const repo = getPrivilegedLeadRepository();
    const existing = (await repo.list()).find(
      (l) => l.email?.trim().toLowerCase() === input.email,
    );
    let leadId: string;
    let leadDeduped = false;
    if (existing) {
      leadId = existing.id;
      leadDeduped = true;
      if (input.phone && !existing.phone?.trim()) {
        await repo.update(existing.id, { phone: input.phone });
      }
    } else {
      const lead = await repo.create({
        ...mapIngestToLeadCreate({
          name: input.name,
          email: input.email,
          company: input.company ?? "",
          message: input.notes ?? "Solicitud de cita desde la web.",
        }),
        phone: input.phone ?? null,
      });
      leadId = lead.id;
    }

    const title =
      input.kind === "other" && input.subject
        ? input.subject
        : `${KIND_TITLE[input.kind]} — ${input.name}`;
    const event = await store.insertPendingEvent({
      leadId,
      type: input.kind === "other" ? "other" : "call",
      title: title.slice(0, 160),
      startsAt,
      endsAt,
      bookingKind: input.kind,
      bookingFormat: input.format,
      bookingNotes: input.notes ?? null,
      locale: input.locale,
      createdBy: adminId,
    });

    await logAudit({
      actor: AUDIT_SYSTEM_ACTOR,
      action: "event.created",
      entity: "event",
      entityId: event.id,
      leadId,
      diff: {
        fields: [],
        meta: {
          type: input.kind === "other" ? "other" : "call",
          source: "landing",
          status: "pending",
          kind: input.kind,
          format: input.format,
          duration: input.duration,
          consentVersion: input.consentVersion,
        },
      },
    });

    const when = madridParts(startsAt);
    try {
      await sendBookingNotification({
        name: input.name,
        email: input.email,
        company: input.company,
        phone: input.phone,
        kind: input.kind,
        format: input.format,
        duration: input.duration,
        startsAt,
        endsAt,
        notes: input.notes,
        eventId: event.id,
        madridDate: when.date,
        locale: input.locale,
      });
    } catch (e) {
      logRouteError(
        { route: ROUTE, errorClass: errorClassOf(e), requestId },
        "warn",
      );
    }

    // Acuse al cliente: fail-open, nunca bloquea ni falla la reserva.
    try {
      const ack = await sendClientEmail(createSupabaseAdminClient, "ack", {
        eventId: event.id,
        leadId,
        startsAt,
        endsAt,
        meetingUrl: null,
        locale: input.locale,
        to: input.email,
      });
      if (ack.status === "failed") {
        logRouteError({ route: ROUTE, errorClass: `Ack:${ack.reason}`, requestId }, "warn");
      }
    } catch (e) {
      logRouteError(
        { route: ROUTE, errorClass: errorClassOf(e), requestId },
        "warn",
      );
    }

    return NextResponse.json(
      { ok: true, id: event.id, leadId, leadDeduped, status: "pending" },
      { status: 201 },
    );
  } catch (e) {
    logRouteError({ route: ROUTE, status: 500, errorClass: errorClassOf(e), requestId });
    return NextResponse.json(
      { ok: false, error: "No se pudo guardar la cita" },
      { status: 500 },
    );
  }
}
