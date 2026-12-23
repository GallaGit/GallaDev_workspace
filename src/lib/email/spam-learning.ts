import { COMPANY_MAILBOXES } from "./mailboxes";
import { senderDomain } from "./blocklist";

/**
 * Aprender de las marcas de spam (sin IA): al marcar un hilo como spam, el
 * correo futuro de esa dirección va a Spam; «No es spam» olvida lo aprendido.
 * Lógica pura; el acceso a BD está en spam-learning-store.ts.
 *
 * - Se aprende la dirección exacta.
 * - Nunca se aprende un dominio de correo gratuito (gmail, outlook…) ni los
 *   dominios propios.
 * - Si hay {@link DOMAIN_LEARN_THRESHOLD} o más direcciones distintas del mismo
 *   dominio (no gratuito) marcadas como spam, se aprende el dominio entero.
 */

export const DOMAIN_LEARN_THRESHOLD = 3;

/** Proveedores de correo gratuito: bloquear el dominio bloquearía a gente ajena. */
export const FREEMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com",
  "outlook.com", "outlook.es", "hotmail.com", "hotmail.es", "live.com", "live.com.mx", "msn.com",
  "yahoo.com", "yahoo.es", "yahoo.com.mx", "ymail.com", "rocketmail.com",
  "icloud.com", "me.com", "mac.com",
  "proton.me", "protonmail.com", "pm.me",
  "gmx.com", "gmx.net", "gmx.es", "gmx.de",
  "aol.com", "zoho.com", "yandex.com", "yandex.ru", "mail.com", "mail.ru",
  "tutanota.com", "tuta.io", "fastmail.com", "hey.com", "qq.com", "163.com",
  "web.de", "t-online.de", "orange.fr", "free.fr", "wanadoo.fr", "libero.it",
  "terra.com.br", "uol.com.br", "bol.com.br", "prodigy.net.mx",
]);

/** Dominios propios: los de los buzones de la empresa. */
export const OWN_DOMAINS: ReadonlySet<string> = new Set(
  COMPANY_MAILBOXES.map((m) => senderDomain(m) as string),
);

function isSameOrSub(domain: string, set: ReadonlySet<string>): boolean {
  for (const d of set) {
    if (domain === d || domain.endsWith(`.${d}`)) return true;
  }
  return false;
}

export function isFreemailDomain(domain: string): boolean {
  return isSameOrSub(domain.toLowerCase(), FREEMAIL_DOMAINS);
}

export function isOwnDomain(domain: string): boolean {
  return isSameOrSub(domain.toLowerCase(), OWN_DOMAINS);
}

/** Se puede aprender el dominio entero (no gratuito y no propio). */
export function isLearnableDomain(domain: string | null | undefined): boolean {
  const d = (domain ?? "").trim().toLowerCase();
  return !!d && !isFreemailDomain(d) && !isOwnDomain(d);
}

/** Direcciones únicas y válidas, en minúsculas, sin las propias. */
export function learnableAddresses(addresses: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const raw of addresses) {
    const a = (raw ?? "").trim().toLowerCase();
    const d = senderDomain(a);
    if (!a || !d || isOwnDomain(d)) continue;
    out.add(a);
  }
  return [...out];
}

/**
 * Dominios a aprender: los que tras este lote tienen al menos el umbral de
 * direcciones distintas bloqueadas. `knownByDomain` = direcciones ya
 * bloqueadas (manual o aprendidas) por dominio.
 */
export function domainsToLearn(
  newAddresses: readonly string[],
  knownByDomain: ReadonlyMap<string, ReadonlySet<string>>,
  threshold: number = DOMAIN_LEARN_THRESHOLD,
): string[] {
  const touched = new Set<string>();
  for (const a of newAddresses) {
    const d = senderDomain(a);
    if (d && isLearnableDomain(d)) touched.add(d);
  }
  const result: string[] = [];
  for (const d of touched) {
    const all = new Set<string>(knownByDomain.get(d) ?? []);
    for (const a of newAddresses) if (senderDomain(a) === d) all.add(a);
    if (all.size >= threshold) result.push(d);
  }
  return result;
}
