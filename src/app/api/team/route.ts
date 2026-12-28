import { NextResponse } from "next/server";
import { getApiSession, requireAdmin } from "@/lib/api-auth";
import { isValidPersonalCompanyMailbox } from "@/lib/email/mailboxes";
import { isAppRole, type AppRole } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { clientIp, consumeRateLimit, readCappedJson } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit/log-audit";
import { buildAuditDiff } from "@/lib/audit/audit-diff";

const ROLE_RATE_WINDOW_MS = 60_000;
const ROLE_RATE_MAX = 20;
const ROLE_BODY_MAX_BYTES = 2_048;

export const dynamic = "force-dynamic";

export interface TeamMember {
  id: string;
  email: string | null;
  /** null = cuenta autenticada pendiente de rol. */
  role: string | null;
  /** Buzón personal `<local>@galladev.com` (opcional). */
  companyMailbox: string | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const AUTH_PAGE_SIZE = 200;
const AUTH_MAX_PAGES = 50;

/** listUsers() pagina (50 por defecto): sin recorrerlo faltan miembros. */
async function listAllAuthUsers(sb: ReturnType<typeof createSupabaseAdminClient>) {
  const users: Array<{ id: string; email?: string | null }> = [];
  for (let page = 1; page <= AUTH_MAX_PAGES; page++) {
    const { data, error } = await sb.auth.admin.listUsers({
      page,
      perPage: AUTH_PAGE_SIZE,
    });
    if (error) return { users, error };
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < AUTH_PAGE_SIZE) break;
  }
  return { users, error: null };
}

/**
 * GET /api/team — miembros del workspace para asignación de responsable
 * y de rol. Solo Admin: el listado usa service_role (bypass RLS de
 * profiles, que solo permite leer el propio perfil). Incluye cuentas
 * de Auth aún sin rol. Seller y Viewer reciben 403.
 *
 * PATCH /api/team — un Admin asigna Admin, Seller o Viewer y/o el buzón personal.
 * Body: { id, role?, companyMailbox? (null quita el buzón) }. No puede quitarse el Admin a sí mismo.
 * Cupo de 20 cambios/min por Admin e IP; body máximo 2 KB.
 */
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    const sb = createSupabaseAdminClient();
    const [{ data: profiles, error: profilesError }, authUsers] =
      await Promise.all([
        sb.from("profiles").select("id, role, company_mailbox"),
        listAllAuthUsers(sb),
      ]);
    const error = authUsers.error;
    if (error || profilesError) {
      return NextResponse.json(
        {
          error: `No se pudo listar el equipo: ${error?.message ?? profilesError?.message}`,
        },
        { status: 500 },
      );
    }
    const profileRows = (profiles ?? []) as Array<{
      id: string;
      role: string | null;
      company_mailbox?: string | null;
    }>;
    const roleById = new Map(profileRows.map((p) => [p.id, p.role ?? null]));
    const mailboxById = new Map(
      profileRows.map((p) => [p.id, p.company_mailbox ?? null]),
    );
    const seen = new Set<string>();
    const members: TeamMember[] = [];
    for (const user of authUsers.users) {
      seen.add(user.id);
      members.push({
        id: user.id,
        email: user.email ?? null,
        role: roleById.has(user.id) ? (roleById.get(user.id) ?? null) : null,
        companyMailbox: mailboxById.get(user.id) ?? null,
      });
    }
    for (const [id, role] of roleById) {
      if (seen.has(id)) continue;
      members.push({ id, email: null, role, companyMailbox: mailboxById.get(id) ?? null });
    }
    return NextResponse.json({ members });
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Error al listar el equipo";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const actor = await getApiSession();
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "No autorizado", code: "unauthenticated" },
      { status: 401 },
    );
  }

  if (
    await consumeRateLimit("team:role-patch", `${actor.id}:${clientIp(request)}`, {
      windowMs: ROLE_RATE_WINDOW_MS,
      max: ROLE_RATE_MAX,
    })
  ) {
    return NextResponse.json(
      { ok: false, error: "Demasiadas solicitudes" },
      { status: 429 },
    );
  }

  const parsed = await readCappedJson(request, ROLE_BODY_MAX_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.status === 413 ? "Body demasiado grande" : "JSON no válido" },
      { status: parsed.status },
    );
  }
  const raw = parsed.value;
  if (!raw || typeof raw !== "object") {
    return NextResponse.json({ error: "JSON no válido" }, { status: 400 });
  }
  const body = raw as { id?: unknown; role?: unknown; companyMailbox?: unknown };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const hasRole = body.role !== undefined;
  const hasMailbox = body.companyMailbox !== undefined;
  const role = body.role as AppRole;
  if (!UUID_RE.test(id) || (!hasRole && !hasMailbox)) {
    return NextResponse.json(
      { error: "Indica un usuario y un rol o un buzón" },
      { status: 400 },
    );
  }
  if (hasRole && !isAppRole(role)) {
    return NextResponse.json(
      { error: "Indica un usuario y un rol Admin, Seller o Viewer" },
      { status: 400 },
    );
  }
  let companyMailbox: string | null = null;
  if (hasMailbox) {
    const raw = body.companyMailbox;
    if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
      companyMailbox = null;
    } else if (typeof raw === "string" && isValidPersonalCompanyMailbox(raw.trim().toLowerCase())) {
      companyMailbox = raw.trim().toLowerCase();
    } else {
      return NextResponse.json(
        {
          error:
            "El buzón debe ser <nombre>@galladev.com (distinto de hola@galladev.com)",
        },
        { status: 400 },
      );
    }
  }
  if (hasRole && id === actor.id && role !== "Admin") {
    return NextResponse.json(
      { error: "No puedes quitarte el rol de Admin" },
      { status: 400 },
    );
  }

  try {
    const sb = createSupabaseAdminClient();
    const { data: prev } = await sb
      .from("profiles")
      .select("role, company_mailbox")
      .eq("id", id)
      .maybeSingle();
    if (hasMailbox && companyMailbox) {
      const { data: taken } = await sb
        .from("profiles")
        .select("id")
        .eq("company_mailbox", companyMailbox)
        .neq("id", id)
        .limit(1);
      if (taken && taken.length > 0) {
        return NextResponse.json(
          { error: "Ese buzón ya está asignado a otra cuenta" },
          { status: 409 },
        );
      }
    }
    const patch: Record<string, unknown> = { id };
    if (hasRole) patch.role = role satisfies AppRole;
    if (hasMailbox) patch.company_mailbox = companyMailbox;
    const { error } = await sb
      .from("profiles")
      .upsert(patch, { onConflict: "id" });
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "Ese buzón ya está asignado a otra cuenta" },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: `No se pudo guardar el cambio: ${error.message}` },
        { status: 500 },
      );
    }
    const fields = [
      ...(hasRole ? ["role"] : []),
      ...(hasMailbox ? ["company_mailbox"] : []),
    ];
    await logAudit({
      actor,
      action: hasRole ? "team.role_changed" : "team.mailbox_changed",
      entity: "profile",
      entityId: id,
      diff: buildAuditDiff(
        fields,
        fields,
        {
          ...(hasRole ? { role: prev?.role ?? null } : {}),
          ...(hasMailbox ? { company_mailbox: prev?.company_mailbox ?? null } : {}),
        },
        {
          ...(hasRole ? { role } : {}),
          ...(hasMailbox ? { company_mailbox: companyMailbox } : {}),
        },
      ),
    });
    return NextResponse.json({
      ok: true,
      member: {
        id,
        ...(hasRole ? { role } : {}),
        ...(hasMailbox ? { companyMailbox } : {}),
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error al asignar el rol";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
