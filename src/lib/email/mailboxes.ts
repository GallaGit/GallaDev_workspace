/**
 * Company mailboxes allowed in Correo (no catch-all).
 * Shared by inbound verify, store, reply, and UI filter chips.
 */

export const SHARED_MAILBOX = "hola@galladev.com";

/** Buzones conocidos (fallback offline/tests); los personales reales viven en profiles. */
export const COMPANY_MAILBOXES = [SHARED_MAILBOX, "ociel@galladev.com"] as const;

export type CompanyMailbox = string;

const PERSONAL_MAILBOX_RE = /^[a-z0-9._+-]+@galladev\.com$/;

/** `<local>@galladev.com` en minúsculas, distinto del buzón compartido. */
export function isValidPersonalCompanyMailbox(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value === value.trim().toLowerCase() &&
    PERSONAL_MAILBOX_RE.test(value) &&
    value !== SHARED_MAILBOX
  );
}

function capitalize(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

function nameFromLocal(local: string): string {
  return (
    local
      .split(/[._+-]+/)
      .filter(Boolean)
      .map(capitalize)
      .join(" ") || local
  );
}

/** Normalize "Name <addr@x>" or bare addr to lowercase email. */
export function extractEmailAddress(address: string): string {
  const match = /<([^>]+)>/.exec(address);
  return (match?.[1] ?? address).trim().toLowerCase();
}

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Correo externo usable como destinatario.
 * Rechaza vacío, basura, más de 320 caracteres y saltos de línea.
 */
export function isValidExternalEmail(value: string): boolean {
  if (!value || /[\r\n]/.test(value)) return false;
  const email = extractEmailAddress(value);
  return BASIC_EMAIL_RE.test(email) && email.length <= 320;
}

/** Cualquier dirección interna de GallaDev (compartida o personal). */
export function isCompanyMailbox(value: string): value is CompanyMailbox {
  return value === SHARED_MAILBOX || isValidPersonalCompanyMailbox(value);
}

export function isAllowedRecipient(
  addresses: string[],
  allowed: readonly string[] = COMPANY_MAILBOXES,
): boolean {
  return addresses.some((a) => allowed.includes(extractEmailAddress(a)));
}

/**
 * First allowlisted address in to/cc/bcc order.
 * Prefer to, then cc, then bcc. Within each list, `allowed` order.
 */
export function resolveMailbox(
  to: string[] = [],
  cc: string[] = [],
  bcc: string[] = [],
  allowed: readonly string[] = COMPANY_MAILBOXES,
): CompanyMailbox | null {
  const pools = [to, cc, bcc].map((list) => list.map(extractEmailAddress));
  for (const pool of pools) {
    for (const mailbox of allowed) {
      if (pool.includes(mailbox)) return mailbox;
    }
  }
  return null;
}

export function displayFrom(mailbox: CompanyMailbox): {
  address: CompanyMailbox;
  name: string;
  from: string;
} {
  const address = mailbox.trim().toLowerCase();
  const name =
    address === SHARED_MAILBOX
      ? "GallaDev"
      : nameFromLocal(address.split("@")[0] ?? address);
  return { address, name, from: `${name} <${address}>` };
}

export function mailboxChipLabel(mailbox: string): string {
  const local = mailbox.split("@")[0] ?? mailbox;
  return local;
}

export function defaultMailbox(): CompanyMailbox {
  return SHARED_MAILBOX;
}
