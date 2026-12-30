import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCronRequest } from "@/lib/retention/retention";
import { parseWindowHours, runReminders } from "@/lib/events/reminders";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/cron/reminders — recordatorio por correo de las citas web
 * programadas (Vercel Cron). Auth: `Authorization: Bearer <CRON_SECRET>`, sin
 * sesión. Idempotente (ver runReminders). `?window_hours=` (24–72, def. 24)
 * ensancha la ventana cuando el cron corre una vez al día. La respuesta solo
 * lleva recuentos.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json(
      { ok: false, error: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }
  const windowHours = parseWindowHours(new URL(request.url).searchParams.get("window_hours"));
  try {
    const result = await runReminders(createSupabaseAdminClient, { windowHours });
    console.info(
      `[reminders] window=${windowHours}h considered=${result.considered} sent=${result.sent} skipped=${result.skipped} failed=${result.failed}`,
    );
    return NextResponse.json({ ok: true, windowHours, ...result }, { headers: NO_STORE });
  } catch {
    console.error("[reminders] failed");
    return NextResponse.json(
      { ok: false, error: "reminders_failed" },
      { status: 500, headers: NO_STORE },
    );
  }
}
