import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorClassOf, logRouteError } from "@/lib/route-log";
import { matchBlockedSender, type BlockRule } from "./blocklist";

/**
 * Reglas de bloqueo vigentes. Un fallo (p. ej. migración sin aplicar) nunca
 * tumba el webhook: se registra y el correo entra como normal.
 */
export async function loadBlockRules(admin: SupabaseClient): Promise<BlockRule[]> {
  try {
    const { data, error } = await admin
      .from("email_blocked_senders")
      .select("kind, value");
    if (error) {
      logRouteError(
        { route: "inbound-store", errorClass: `Supabase:${error.code}` },
        "warn",
      );
      return [];
    }
    return ((data ?? []) as BlockRule[]).filter(
      (r) => r && (r.kind === "address" || r.kind === "domain") && r.value,
    );
  } catch (e) {
    logRouteError(
      { route: "inbound-store", errorClass: errorClassOf(e) },
      "warn",
    );
    return [];
  }
}

/** true si el remitente está bloqueado: el hilo va a Spam, no se descarta. */
export async function isSenderBlocked(
  admin: SupabaseClient,
  fromAddress: string,
): Promise<boolean> {
  return matchBlockedSender(fromAddress, await loadBlockRules(admin)) !== null;
}
