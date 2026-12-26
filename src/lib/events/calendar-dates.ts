import { EVENT_DEFAULT_TIMEZONE } from "@/lib/domain/event";

export const CALENDAR_VIEWS = ["month", "week", "day", "agenda"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

const MS_DAY = 86_400_000;

function parseDate(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return formatDate(parseDate(date) + n * MS_DAY);
}

export function addMonths(date: string, n: number): string {
  const d = new Date(parseDate(date));
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return formatDate(target.getTime());
}

/** Lunes = 0 ... domingo = 6. */
export function weekdayIndex(date: string): number {
  return (new Date(parseDate(date)).getUTCDay() + 6) % 7;
}

export function startOfWeek(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function partsIn(ms: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_DEFAULT_TIMEZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(ms))) {
    out[p.type] = p.value;
  }
  return out;
}

/** Fecha y hora de pared en Europe/Madrid de un instante ISO. */
export function madridParts(iso: string): { date: string; time: string } {
  const p = partsIn(Date.parse(iso));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function offsetMs(ms: number): number {
  const p = partsIn(ms);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
  );
  return asUtc - Math.floor(ms / 60_000) * 60_000;
}

/** Hora de pared de Madrid ("2026-12-30", "10:00") a instante ISO UTC. */
export function madridToIso(date: string, time: string): string {
  const [h, mi] = time.split(":").map(Number);
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ms = guess - offsetMs(guess);
  ms = guess - offsetMs(ms);
  return new Date(ms).toISOString();
}

export function todayMadrid(now = new Date()): string {
  return madridParts(now.toISOString()).date;
}

export interface CalendarRange {
  /** Primer y último día mostrados (ambos incluidos). */
  firstDay: string;
  lastDay: string;
  days: string[];
  fromIso: string;
  toIso: string;
}

export function computeRange(view: CalendarView, anchor: string): CalendarRange {
  let firstDay: string;
  let lastDay: string;
  if (view === "month") {
    firstDay = startOfWeek(startOfMonth(anchor));
    const monthEnd = addDays(addMonths(startOfMonth(anchor), 1), -1);
    lastDay = addDays(startOfWeek(monthEnd), 6);
  } else if (view === "week") {
    firstDay = startOfWeek(anchor);
    lastDay = addDays(firstDay, 6);
  } else if (view === "day") {
    firstDay = anchor;
    lastDay = anchor;
  } else {
    firstDay = anchor;
    lastDay = addDays(anchor, 29);
  }
  const days: string[] = [];
  for (let d = firstDay; d <= lastDay; d = addDays(d, 1)) days.push(d);
  return {
    firstDay,
    lastDay,
    days,
    fromIso: madridToIso(firstDay, "00:00"),
    toIso: madridToIso(addDays(lastDay, 1), "00:00"),
  };
}

export function shiftAnchor(view: CalendarView, anchor: string, dir: -1 | 1): string {
  if (view === "month") return addMonths(anchor, dir);
  if (view === "week") return addDays(anchor, 7 * dir);
  if (view === "day") return addDays(anchor, dir);
  return addDays(anchor, 30 * dir);
}
