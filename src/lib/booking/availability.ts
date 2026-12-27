/**
 * Disponibilidad de citas web (lógica pura, sin I/O).
 * Horario abierto L–V 09:00–14:00 y 16:00–19:00 en Europe/Madrid.
 */
import { madridParts, madridToIso, todayMadrid } from "@/lib/events/calendar-dates";

export const BOOKING_TIMEZONE = "Europe/Madrid";
export const BOOKING_DURATIONS = [15, 30, 60] as const;
export type BookingDuration = (typeof BOOKING_DURATIONS)[number];

export const MIN_LEAD_MS = 2 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 31;

/** Bloques abiertos en minutos desde las 00:00 de pared de Madrid. */
const BLOCKS: ReadonlyArray<readonly [number, number]> = [
  [9 * 60, 14 * 60],
  [16 * 60, 19 * 60],
];

export interface BusyInterval {
  startsAt: string;
  endsAt: string;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
  date: string;
  label: string;
}

export function slotStepMinutes(duration: BookingDuration): number {
  return duration === 15 ? 15 : 30;
}

export function isBookingDuration(v: unknown): v is BookingDuration {
  return (BOOKING_DURATIONS as readonly unknown[]).includes(v);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function utcDay(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysIso(date: string, days: number): string {
  return new Date(utcDay(date) + days * 86_400_000).toISOString().slice(0, 10);
}

function isWeekday(date: string): boolean {
  const dow = new Date(utcDay(date)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function overlaps(a: BusyInterval, startMs: number, endMs: number): boolean {
  return Date.parse(a.startsAt) < endMs && Date.parse(a.endsAt) > startMs;
}

export function hasConflict(busy: readonly BusyInterval[], startsAt: string, endsAt: string): boolean {
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  return busy.some((b) => overlaps(b, s, e));
}

export type RangeResult =
  | { ok: true; from: string; to: string }
  | { ok: false; error: string };

/** `from`/`to` inclusivos, hasta 31 días, sin fechas pasadas (hoy en Madrid). */
export function validateRange(
  from: string | null,
  to: string | null,
  now: Date = new Date(),
): RangeResult {
  if (!from || !to || !isValidDate(from) || !isValidDate(to)) {
    return { ok: false, error: "from y to deben ser fechas YYYY-MM-DD" };
  }
  if (to < from) return { ok: false, error: "to debe ser igual o posterior a from" };
  if (from < todayMadrid(now)) return { ok: false, error: "No se admiten fechas pasadas" };
  const days = (utcDay(to) - utcDay(from)) / 86_400_000 + 1;
  if (days > MAX_RANGE_DAYS) {
    return { ok: false, error: `El rango máximo es de ${MAX_RANGE_DAYS} días` };
  }
  return { ok: true, from, to };
}

export function generateSlots(params: {
  from: string;
  to: string;
  duration: BookingDuration;
  busy: readonly BusyInterval[];
  now?: Date;
}): Slot[] {
  const now = params.now ?? new Date();
  const earliest = now.getTime() + MIN_LEAD_MS;
  const step = slotStepMinutes(params.duration);
  const slots: Slot[] = [];
  for (let day = params.from; day <= params.to; day = addDaysIso(day, 1)) {
    if (!isWeekday(day)) continue;
    for (const [open, close] of BLOCKS) {
      for (let start = open; start + params.duration <= close; start += step) {
        const startsAt = madridToIso(day, hhmm(start));
        const endsAt = madridToIso(day, hhmm(start + params.duration));
        if (Date.parse(startsAt) < earliest) continue;
        if (hasConflict(params.busy, startsAt, endsAt)) continue;
        slots.push({ startsAt, endsAt, date: day, label: hhmm(start) });
      }
    }
  }
  return slots;
}

/** ¿`startsAt` es un inicio válido (horario, rejilla y antelación mínima)? */
export function isWithinOpeningHours(startsAt: string, duration: BookingDuration): boolean {
  const ms = Date.parse(startsAt);
  if (Number.isNaN(ms)) return false;
  const { date, time } = madridParts(new Date(ms).toISOString());
  if (!isWeekday(date)) return false;
  const [h, m] = time.split(":").map(Number);
  const start = h * 60 + m;
  if (start % slotStepMinutes(duration) !== 0) return false;
  if (new Date(ms).getUTCSeconds() !== 0 || ms % 60_000 !== 0) return false;
  return BLOCKS.some(([open, close]) => start >= open && start + duration <= close);
}

export function meetsMinLead(startsAt: string, now: Date = new Date()): boolean {
  return Date.parse(startsAt) >= now.getTime() + MIN_LEAD_MS;
}

export function endsAtFor(startsAt: string, duration: BookingDuration): string {
  return new Date(Date.parse(startsAt) + duration * 60_000).toISOString();
}
