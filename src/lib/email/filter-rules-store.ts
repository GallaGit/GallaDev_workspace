import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorClassOf, logRouteError } from "@/lib/route-log";
import {
  FILTER_ACTIONS,
  FILTER_FIELDS,
  type FilterRule,
} from "./filter-rules";

/**
 * Reglas de usuario vigentes (más antiguas primero). Un fallo (p. ej. migración
 * sin aplicar) nunca tumba el webhook: se registra y el correo entra normal.
 */
export async function loadFilterRules(admin: SupabaseClient): Promise<FilterRule[]> {
  try {
    const { data, error } = await admin
      .from("email_filter_rules")
      .select("id, field, value, action, created_at")
      .order("created_at", { ascending: true });
    if (error) {
      logRouteError(
        { route: "inbound-store", errorClass: `Supabase:${error.code}` },
        "warn",
      );
      return [];
    }
    return ((data ?? []) as FilterRule[]).filter(
      (r) =>
        r &&
        r.value &&
        (FILTER_FIELDS as readonly string[]).includes(r.field) &&
        (FILTER_ACTIONS as readonly string[]).includes(r.action),
    );
  } catch (e) {
    logRouteError(
      { route: "inbound-store", errorClass: errorClassOf(e) },
      "warn",
    );
    return [];
  }
}
