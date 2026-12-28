import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isAppRole,
  isAuthDisabled,
  type AppRole,
  type SessionUser,
} from "@/lib/auth";
import { visitorDeniedResponse } from "@/lib/demo/gate";
import { isVisitorRequest } from "@/lib/demo/visitor-request";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UNAUTHENTICATED = {
  ok: false as const,
  error: "No autorizado",
  code: "unauthenticated" as const,
};

const NO_PROFILE = {
  ok: false as const,
  error:
    "Tu usuario está autenticado pero no tiene un perfil asignado. Contacta al administrador.",
  code: "no_profile" as const,
};

const FORBIDDEN = {
  ok: false as const,
  error: "No tienes permiso para realizar esta acción",
  code: "forbidden" as const,
};

type SessionResolution =
  | { status: "ok"; user: SessionUser }
  | { status: "visitor" }
  | { status: "unauthenticated" }
  | { status: "no_profile" };

/**
 * Defensa en profundidad para route handlers (Paso 2 — Supabase Auth).
 *
 * El proxy ya protege páginas y APIs cuando el auth está activo, pero
 * cada ruta sensible verifica la sesión de forma explícita para no
 * depender de una sola capa.
 *
 * Devuelve `null` si la petición está autorizada (auth local desactivado
 * o usuario Supabase con perfil) o una respuesta 401 JSON si no lo está.
 * Sin fila en `profiles` → denegado (fail-closed: nadie opera sin rol).
 *
 * `allowVisitor` solo en lecturas de la demo (leads, sync, duplicados).
 * El resto de rutas reciben 403 sin abrir Supabase.
 */
export async function requireApiSession(options?: {
  allowVisitor?: boolean;
}): Promise<NextResponse | null> {
  const resolved = await resolveApiSession();
  if (resolved.status === "visitor") {
    return options?.allowVisitor ? null : visitorDeniedResponse();
  }
  if (resolved.status === "ok") return null;
  return sessionDenied(resolved.status);
}

/**
 * Sesión válida y rol incluido en `allowed`.
 * 401 si no hay sesión o perfil; 403 si el rol no alcanza.
 */
export async function requireApiRole(
  allowed: readonly AppRole[],
): Promise<NextResponse | null> {
  const resolved = await resolveApiSession();
  if (resolved.status === "visitor") return visitorDeniedResponse();
  if (resolved.status !== "ok") return sessionDenied(resolved.status);
  if (!allowed.includes(resolved.user.role)) {
    return NextResponse.json(FORBIDDEN, { status: 403 });
  }
  return null;
}

/** Mutaciones de configuración y automatizaciones: solo Admin. */
export function requireAdmin(): Promise<NextResponse | null> {
  return requireApiRole(["Admin"]);
}

/** Escritura de leads y análisis IA: Admin o Seller. Viewer queda fuera. */
export function requireLeadWriter(): Promise<NextResponse | null> {
  return requireApiRole(["Admin", "Seller"]);
}

/** Uso del buzón Correo (leer, redactar, borradores, adjuntos): Admin o Seller. */
export function requireCorreoAccess(): Promise<NextResponse | null> {
  return requireApiRole(["Admin", "Seller"]);
}

/**
 * Como requireCorreoAccess pero devuelve también el actor para filtrar por
 * buzón (`allowedMailboxesForUser`). Fail-closed.
 */
export async function requireCorreoActor(): Promise<
  { actor: SessionUser; denied: null } | { actor: null; denied: NextResponse }
> {
  const resolved = await resolveApiSession();
  if (resolved.status === "visitor") {
    return { actor: null, denied: visitorDeniedResponse() };
  }
  if (resolved.status !== "ok") {
    return { actor: null, denied: sessionDenied(resolved.status) };
  }
  if (resolved.user.role !== "Admin" && resolved.user.role !== "Seller") {
    return { actor: null, denied: NextResponse.json(FORBIDDEN, { status: 403 }) };
  }
  return { actor: resolved.user, denied: null };
}

function sessionDenied(status: Exclude<SessionResolution["status"], "ok">) {
  if (status === "no_profile") {
    return NextResponse.json(NO_PROFILE, { status: 401 });
  }
  return NextResponse.json(UNAUTHENTICATED, { status: 401 });
}

/** Sesión API: usuario Supabase + rol de `profiles` (null si no autorizado). */
export async function getApiSession(
  client?: SupabaseClient,
): Promise<SessionUser | null> {
  const resolved = await resolveApiSession(client);
  return resolved.status === "ok" ? resolved.user : null;
}

async function resolveApiSession(
  client?: SupabaseClient,
): Promise<SessionResolution> {
  // Antes que AUTH_DISABLED y que Supabase: la cookie de demo no abre la base.
  if (!client && (await isVisitorRequest())) {
    return { status: "visitor" };
  }
  if (isAuthDisabled()) {
    return { status: "ok", user: {
        id: "local",
        email: null,
        role: "Admin",
        companyMailbox: "ociel@galladev.com",
      },
    };
  }
  const sb = client ?? (await createSupabaseServerClient());
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return { status: "unauthenticated" };
  const { data: profile } = await sb
    .from("profiles")
    .select("role, company_mailbox")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || !isAppRole(profile.role)) return { status: "no_profile" };
  return {
    status: "ok",
    user: {
      id: user.id,
      email: user.email ?? null,
      role: profile.role,
      companyMailbox:
        typeof profile.company_mailbox === "string"
          ? profile.company_mailbox
          : null,
    },
  };
}
