/**
 * Reglas de usuario de Correo: «si remitente / dominio / asunto contiene X →
 * Spam o Papelera». Lógica pura (API, webhook y UI). Nunca se descarta un
 * correo: va a Spam o a la Papelera (se borra con la retención habitual).
 */

export const FILTER_FIELDS = ["sender", "domain", "subject"] as const;
export type FilterField = (typeof FILTER_FIELDS)[number];
export const FILTER_ACTIONS = ["spam", "trash"] as const;
export type FilterAction = (typeof FILTER_ACTIONS)[number];

/** Mínimo de caracteres: evita reglas que atrapan casi todo el correo. */
export const FILTER_VALUE_MIN = 3;
export const FILTER_VALUE_MAX = 200;

export type FilterRule = {
  id: string;
  field: FilterField;
  value: string;
  action: FilterAction;
  created_at: string;
};

export type FilterRuleInput = Pick<FilterRule, "field" | "value" | "action">;

export const FILTER_PAYLOAD_ERROR = "Regla no válida";

export function normalizeFilterValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (value.length < FILTER_VALUE_MIN || value.length > FILTER_VALUE_MAX) return null;
  return value;
}

export type FilterPayloadResult =
  | { ok: true; value: FilterRuleInput }
  | { ok: false; error: string };

export function parseFilterPayload(raw: unknown): FilterPayloadResult {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: FILTER_PAYLOAD_ERROR };
  }
  const body = raw as Record<string, unknown>;
  const extra = Object.keys(body).find(
    (k) => k !== "field" && k !== "value" && k !== "action",
  );
  if (extra) return { ok: false, error: "Campo no permitido" };
  if (!(FILTER_FIELDS as readonly unknown[]).includes(body.field)) {
    return { ok: false, error: FILTER_PAYLOAD_ERROR };
  }
  if (!(FILTER_ACTIONS as readonly unknown[]).includes(body.action)) {
    return { ok: false, error: FILTER_PAYLOAD_ERROR };
  }
  const value = normalizeFilterValue(body.value);
  if (!value) {
    return {
      ok: false,
      error: `El texto debe tener entre ${FILTER_VALUE_MIN} y ${FILTER_VALUE_MAX} caracteres`,
    };
  }
  return {
    ok: true,
    value: {
      field: body.field as FilterField,
      value,
      action: body.action as FilterAction,
    },
  };
}

function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at >= 0 ? address.slice(at + 1) : "";
}

/**
 * Primera regla (en el orden recibido) que coincide. Si hay una de Papelera y
 * otra de Spam a la vez, gana la de Papelera por ser la más estricta.
 */
export function matchFilterRule(
  message: { from: string; subject: string | null | undefined },
  rules: readonly Pick<FilterRule, "field" | "value" | "action">[],
): Pick<FilterRule, "field" | "value" | "action"> | null {
  const from = message.from.trim().toLowerCase();
  const subject = (message.subject ?? "").toLowerCase();
  const hits = rules.filter((r) => {
    const v = r.value.toLowerCase();
    if (!v) return false;
    if (r.field === "sender") return from.includes(v);
    if (r.field === "domain") return domainOf(from).includes(v);
    return subject.includes(v);
  });
  return hits.find((r) => r.action === "trash") ?? hits[0] ?? null;
}
