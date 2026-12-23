/**
 * Lista de remitentes bloqueados (Correo). Lógica pura: la usan la API, el
 * webhook de entrada y la UI. Un bloqueo NO descarta el correo: el hilo se
 * guarda en Spam.
 */

export const BLOCK_KINDS = ["address", "domain"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const BLOCK_SOURCES = ["manual", "learned"] as const;
export type BlockSource = (typeof BLOCK_SOURCES)[number];

export type BlockedSender = {
  id: string;
  kind: BlockKind;
  value: string;
  /** manual = bloqueo del usuario; learned = aprendido al marcar spam. */
  source?: BlockSource;
  created_at: string;
};

export type BlockRule = Pick<BlockedSender, "kind" | "value">;

const ADDRESS_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Dominio (en minúsculas) de una dirección; null si no tiene. */
export function senderDomain(address: string | null | undefined): string | null {
  const value = (address ?? "").trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return null;
  return value.slice(at + 1);
}

/** Valor normalizado de una regla; null si no es una dirección/dominio válido. */
export function normalizeBlockValue(
  kind: BlockKind,
  raw: string | null | undefined,
): string | null {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value || value.length > 254) return null;
  if (kind === "address") return ADDRESS_RE.test(value) ? value : null;
  const domain = value.startsWith("@") ? value.slice(1) : value;
  return DOMAIN_RE.test(domain) ? domain : null;
}

export type BlockPayloadResult =
  | { ok: true; value: BlockRule }
  | { ok: false; error: string };

export const BLOCK_PAYLOAD_ERROR = "Remitente o dominio no válido";

export function parseBlockPayload(raw: unknown): BlockPayloadResult {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: BLOCK_PAYLOAD_ERROR };
  }
  const body = raw as Record<string, unknown>;
  const extra = Object.keys(body).find((k) => k !== "kind" && k !== "value");
  if (extra) return { ok: false, error: "Campo no permitido" };
  const kind = body.kind;
  if (!(BLOCK_KINDS as readonly unknown[]).includes(kind)) {
    return { ok: false, error: BLOCK_PAYLOAD_ERROR };
  }
  const value = normalizeBlockValue(
    kind as BlockKind,
    typeof body.value === "string" ? body.value : null,
  );
  if (!value) return { ok: false, error: BLOCK_PAYLOAD_ERROR };
  return { ok: true, value: { kind: kind as BlockKind, value } };
}

/**
 * Regla que bloquea a un remitente: dirección exacta, o dominio (también sus
 * subdominios: bloquear `x.com` bloquea `mail.x.com`). null si no hay.
 */
export function matchBlockedSender(
  address: string | null | undefined,
  rules: readonly BlockRule[],
): BlockRule | null {
  const from = (address ?? "").trim().toLowerCase();
  const domain = senderDomain(from);
  if (!from || !domain) return null;
  for (const rule of rules) {
    if (rule.kind === "address" && rule.value === from) return rule;
    if (
      rule.kind === "domain" &&
      (domain === rule.value || domain.endsWith(`.${rule.value}`))
    ) {
      return rule;
    }
  }
  return null;
}
