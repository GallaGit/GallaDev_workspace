import "server-only";

import { NextResponse } from "next/server";
import { getApiSession, requireApiRole } from "@/lib/api-auth";
import type { EventActorSession, EventDeps, Result } from "./event-service";
import { getEventDeps } from "./deps";

export const EVENT_READ_ROLES = ["Admin", "Seller", "Viewer"] as const;
export const EVENT_WRITE_ROLES = ["Admin", "Seller"] as const;

export type EventRouteContext = { session: EventActorSession; deps: EventDeps };

/**
 * 401/403 antes de tocar datos. Dev (propuesto) no figura en ninguna lista
 * de roles, así que recibe 401/403 y nunca llega al servicio.
 */
export async function eventRouteContext(
  roles: readonly ("Admin" | "Seller" | "Viewer")[],
): Promise<EventRouteContext | NextResponse> {
  const denied = await requireApiRole(roles);
  if (denied) return denied;
  const session = await getApiSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "No autorizado", code: "unauthenticated" },
      { status: 401 },
    );
  }
  return { session, deps: await getEventDeps(session) };
}

export function resultResponse<T>(result: Result<T>, okStatus = 200): NextResponse {
  if (result.ok) return NextResponse.json(result.data, { status: okStatus });
  return NextResponse.json(
    { error: result.error, code: result.code },
    { status: result.status },
  );
}

export async function readJson(request: Request): Promise<unknown | typeof BAD_JSON> {
  try {
    return await request.json();
  } catch {
    return BAD_JSON;
  }
}

export const BAD_JSON = Symbol("bad-json");

export function badJsonResponse(): NextResponse {
  return NextResponse.json({ error: "JSON no válido", code: "invalid_body" }, { status: 400 });
}
