/**
 * Límite por remitente en el webhook de entrada. Lo que supera el límite NO se
 * descarta: el hilo se guarda en Spam. Ajustar solo aquí.
 */
export const SENDER_RATE_WINDOW_MS = 10 * 60 * 1000;
/** Mensajes por dirección de remitente dentro de la ventana. */
export const SENDER_RATE_MAX_PER_ADDRESS = 10;
/** Mensajes por dominio de remitente dentro de la ventana (suma de sus direcciones). */
export const SENDER_RATE_MAX_PER_DOMAIN = 30;

export type SenderRateCounts = { address: number; domain: number };

/**
 * `counts` son los mensajes ya guardados en la ventana (sin contar el actual):
 * el límite se supera cuando el actual sería el (max + 1).
 */
export function exceedsSenderRate(counts: SenderRateCounts): boolean {
  return (
    counts.address >= SENDER_RATE_MAX_PER_ADDRESS ||
    counts.domain >= SENDER_RATE_MAX_PER_DOMAIN
  );
}
