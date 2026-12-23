import type { SupabaseClient } from "@supabase/supabase-js";
import { errorClassOf, logRouteError } from "@/lib/route-log";
import { senderDomain } from "./blocklist";
import {
  domainsToLearn,
  learnableAddresses,
} from "./spam-learning";

function warn(errorClass: string) {
  logRouteError({ route: "spam-learning", errorClass }, "warn");
}

/**
 * Marcar spam → aprender. Inserta las direcciones como `source = 'learned'`
 * (si ya existe una entrada, manual o aprendida, no se toca) y, con 3+
 * direcciones distintas de un dominio no gratuito, el dominio. Nunca lanza:
 * un fallo se registra y el marcado como spam ya hecho sigue valiendo.
 */
export async function learnSpamSenders(
  client: SupabaseClient,
  fromAddresses: readonly (string | null | undefined)[],
): Promise<{ addresses: string[]; domains: string[] }> {
  const addresses = learnableAddresses(fromAddresses);
  if (addresses.length === 0) return { addresses: [], domains: [] };
  try {
    const { error } = await client.from("email_blocked_senders").upsert(
      addresses.map((value) => ({ kind: "address", value, source: "learned" })),
      { onConflict: "kind,value", ignoreDuplicates: true },
    );
    if (error) {
      warn(`Supabase:${error.code}`);
      return { addresses: [], domains: [] };
    }

    const domains = [
      ...new Set(addresses.map((a) => senderDomain(a)).filter((d): d is string => !!d)),
    ];
    const known = new Map<string, Set<string>>();
    for (const domain of domains) {
      const { data } = await client
        .from("email_blocked_senders")
        .select("value")
        .eq("kind", "address")
        .ilike("value", `%@${domain.replace(/[%_\\]/g, "\\$&")}`);
      known.set(
        domain,
        new Set(((data ?? []) as { value: string }[]).map((r) => r.value)),
      );
    }
    const learnDomains = domainsToLearn(addresses, known);
    if (learnDomains.length > 0) {
      const { error: domErr } = await client.from("email_blocked_senders").upsert(
        learnDomains.map((value) => ({ kind: "domain", value, source: "learned" })),
        { onConflict: "kind,value", ignoreDuplicates: true },
      );
      if (domErr) warn(`Supabase:${domErr.code}`);
    }
    return { addresses, domains: learnDomains };
  } catch (e) {
    warn(errorClassOf(e));
    return { addresses: [], domains: [] };
  }
}

/**
 * «No es spam» → olvidar. Borra solo entradas `source = 'learned'` de esa
 * dirección y de su dominio; los bloqueos manuales no se tocan.
 */
export async function unlearnSpamSenders(
  client: SupabaseClient,
  fromAddresses: readonly (string | null | undefined)[],
): Promise<void> {
  const addresses = [
    ...new Set(
      fromAddresses
        .map((a) => (a ?? "").trim().toLowerCase())
        .filter((a) => senderDomain(a) !== null),
    ),
  ];
  if (addresses.length === 0) return;
  const domains = [
    ...new Set(addresses.map((a) => senderDomain(a)).filter((d): d is string => !!d)),
  ];
  try {
    const byAddress = await client
      .from("email_blocked_senders")
      .delete()
      .eq("source", "learned")
      .eq("kind", "address")
      .in("value", addresses);
    if (byAddress.error) warn(`Supabase:${byAddress.error.code}`);
    const byDomain = await client
      .from("email_blocked_senders")
      .delete()
      .eq("source", "learned")
      .eq("kind", "domain")
      .in("value", domains);
    if (byDomain.error) warn(`Supabase:${byDomain.error.code}`);
  } catch (e) {
    warn(errorClassOf(e));
  }
}

/** Aplica el aprendizaje de un PATCH de estado: spam true aprende, false olvida. */
export async function applySpamLearning(
  client: SupabaseClient,
  spam: boolean | undefined,
  fromAddresses: readonly (string | null | undefined)[],
): Promise<void> {
  if (spam === true) await learnSpamSenders(client, fromAddresses);
  else if (spam === false) await unlearnSpamSenders(client, fromAddresses);
}
