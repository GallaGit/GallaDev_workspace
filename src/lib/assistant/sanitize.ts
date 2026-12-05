import { randomUUID } from "node:crypto";

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
const FENCE_MARKERS = /<\/?\s*untrusted_data[^>]*>?/gi;
const ROLE_MARKERS =
  /<\|[^>]*\|>|<\/?\s*(?:system|assistant|user|tool|developer)\s*>|^\s*(?:system|assistant|developer)\s*:/gim;

export const NOTES_MAX_CHARS = 600;
export const ACTIVITY_MAX_CHARS = 200;
export const LABEL_MAX_CHARS = 120;

/**
 * Sanea texto que no es de confianza: sin caracteres de control, sin marcadores
 * que imiten los delimitadores o roles, espacio normalizado y longitud acotada.
 */
export function sanitizeUntrusted(
  value: string | null | undefined,
  maxChars: number,
): string {
  if (!value) return "";
  const cleaned = value
    .replace(CONTROL_CHARS, " ")
    .replace(FENCE_MARKERS, " ")
    .replace(ROLE_MARKERS, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}…` : cleaned;
}

export function newFenceId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 16);
}

/** Envuelve texto ya saneado en un bloque de datos con delimitador aleatorio por petición. */
export function fenceUntrusted(fenceId: string, text: string): string {
  return `<untrusted_data id="${fenceId}">${text}</untrusted_data>`;
}

/** Sanea y encierra en un solo paso; vacío si no hay texto. */
export function fenceText(
  fenceId: string,
  value: string | null | undefined,
  maxChars: number,
): string | null {
  const text = sanitizeUntrusted(value, maxChars);
  return text ? fenceUntrusted(fenceId, text) : null;
}
