import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorClassOf, logRouteError } from "@/lib/route-log";
import { senderDomain } from "./blocklist";
import { isCompanyMailbox } from "./mailboxes";
import {
  SENDER_RATE_WINDOW_MS,
  exceedsSenderRate,
} from "./inbound-guards";

/**
 * true si el remitente ya superó el límite en la ventana (el mensaje actual va a
 * Spam). Cuenta los mensajes entrantes guardados; un fallo de BD no marca spam.
 */
export async function isSenderOverRate(
  admin: SupabaseClient,
  fromAddress: string,
  now: number = Date.now(),
): Promise<boolean> {
  const address = fromAddress.trim().toLowerCase();
  const domain = senderDomain(address);
  if (!address || !domain || isCompanyMailbox(address)) return false;
  const since = new Date(now - SENDER_RATE_WINDOW_MS).toISOString();
  try {
    const base = () =>
      admin
        .from("email_messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "inbound")
        .gte("received_at", since);
    const [byAddress, byDomain] = await Promise.all([
      base().eq("from_address", address),
      base().ilike("from_address", `%@${domain.replace(/[%_\\]/g, "\\$&")}`),
    ]);
    if (byAddress.error || byDomain.error) {
      logRouteError(
        {
          route: "inbound-store",
          errorClass: `Supabase:${(byAddress.error ?? byDomain.error)?.code}`,
        },
        "warn",
      );
      return false;
    }
    return exceedsSenderRate({
      address: byAddress.count ?? 0,
      domain: byDomain.count ?? 0,
    });
  } catch (e) {
    logRouteError({ route: "inbound-store", errorClass: errorClassOf(e) }, "warn");
    return false;
  }
}
