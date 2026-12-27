"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { madridParts, todayMadrid, weekdayIndex, type CalendarView } from "@/lib/events/calendar-dates";
import type { CalendarItem } from "./event-api";

const MAX_PER_CELL = 3;

export function itemDay(item: CalendarItem): string {
  return item.kind === "event" ? madridParts(item.startsAt).date : item.date;
}

function itemSortKey(item: CalendarItem): string {
  return item.kind === "event" ? `1${madridParts(item.startsAt).time}` : "0";
}

export function groupByDay(items: readonly CalendarItem[]): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const day = itemDay(item);
    map.set(day, [...(map.get(day) ?? []), item]);
  }
  for (const list of map.values()) list.sort((a, b) => itemSortKey(a).localeCompare(itemSortKey(b)));
  return map;
}

function useDayFormat() {
  const locale = useLocale();
  return {
    weekday: (day: string) =>
      new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)),
    long: (day: string) =>
      new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
        new Date(`${day}T12:00:00Z`),
      ),
  };
}

const KIND_STYLE: Record<string, string> = {
  call: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
  meeting: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
  other: "bg-gris-100 text-grafito dark:bg-gris-800 dark:text-gris-100",
  follow_up: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
};

function ItemChip({
  item,
  onOpen,
  showTime = true,
}: {
  item: CalendarItem;
  onOpen: (id: string) => void;
  showTime?: boolean;
}) {
  const t = useTranslations("calendar");
  if (item.kind === "follow_up") {
    return (
      <Link
        href={`/leads?lead=${item.leadId}`}
        data-testid="calendar-item-follow-up"
        title={t("followUp.readOnly")}
        className={cn("block truncate rounded px-1.5 py-0.5 text-left text-[11px]", KIND_STYLE.follow_up)}
      >
        {t("followUp.label")}: {item.title}
      </Link>
    );
  }
  const time = madridParts(item.startsAt).time;
  const dim = item.status === "canceled" || item.status === "no_show";
  return (
    <button
      type="button"
      data-testid="calendar-item-event"
      onClick={() => onOpen(item.id)}
      className={cn(
        "block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px]",
        KIND_STYLE[item.type],
        dim && "line-through opacity-60",
        item.status === "done" && "opacity-80",
        item.status === "pending" && "border border-dashed border-current",
      )}
    >
      {item.status === "pending" ? (
        <span data-testid="calendar-item-pending" className="mr-1 font-semibold">{t("status.pending")}:</span>
      ) : null}
      {showTime ? `${time} ` : ""}
      {item.title || t("noTitle")}
    </button>
  );
}

export function CalendarGrid({
  view,
  days,
  anchor,
  items,
  onOpen,
  onDayClick,
}: {
  view: CalendarView;
  days: readonly string[];
  anchor: string;
  items: readonly CalendarItem[];
  onOpen: (id: string) => void;
  onDayClick?: (day: string) => void;
}) {
  const t = useTranslations("calendar");
  const fmt = useDayFormat();
  const byDay = groupByDay(items);
  const today = todayMadrid();

  if (view === "agenda" || view === "day") {
    const shown = view === "day" ? days : days.filter((d) => byDay.has(d));
    if (view === "agenda" && shown.length === 0) {
      return <p className="p-4 text-sm text-(--muted-fg)" data-testid="calendar-empty">{t("empty")}</p>;
    }
    return (
      <ol className="space-y-3 p-3" data-testid={`calendar-${view}`}>
        {shown.map((day) => (
          <li key={day}>
            <h3 className={cn("mb-1 text-xs font-semibold capitalize", day === today && "text-rojo")}>{fmt.long(day)}</h3>
            <ul className="space-y-1">
              {(byDay.get(day) ?? []).map((item) => (
                <li key={item.id}>
                  <ItemChip item={item} onOpen={onOpen} />
                  {item.kind === "event" && item.status !== "scheduled" ? (
                    <span className="ml-1 text-[10px] text-(--muted-fg)">{t(`status.${item.status}`)}</span>
                  ) : null}
                </li>
              ))}
              {(byDay.get(day) ?? []).length === 0 ? <li className="text-xs text-(--muted-fg)">{t("empty")}</li> : null}
            </ul>
          </li>
        ))}
      </ol>
    );
  }

  const isMonth = view === "month";
  return (
    <div data-testid={`calendar-${view}`} className="p-2">
      <div className="grid grid-cols-7 gap-px text-center text-[11px] font-medium text-(--muted-fg)">
        {days.slice(0, 7).map((d) => (
          <div key={d} className="py-1 capitalize">{fmt.weekday(d)}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px rounded-md border border-(--border) bg-(--border)">
        {days.map((day) => {
          const list = byDay.get(day) ?? [];
          const outside = isMonth && day.slice(0, 7) !== anchor.slice(0, 7);
          const visible = isMonth ? list.slice(0, MAX_PER_CELL) : list;
          return (
            <div
              key={day}
              data-testid="calendar-day"
              data-day={day}
              className={cn("flex min-h-24 flex-col gap-0.5 bg-(--bg) p-1", outside && "opacity-50", !isMonth && "min-h-48")}
            >
              <button
                type="button"
                onClick={() => onDayClick?.(day)}
                disabled={!onDayClick}
                aria-label={fmt.long(day)}
                className={cn(
                  "self-start rounded px-1 text-[11px] tabular-nums",
                  day === today ? "bg-rojo font-semibold text-blanco" : "text-(--muted-fg)",
                  weekdayIndex(day) >= 5 && day !== today && "opacity-80",
                )}
              >
                {Number(day.slice(8))}
              </button>
              {visible.map((item) => (
                <ItemChip key={item.id} item={item} onOpen={onOpen} />
              ))}
              {list.length > visible.length ? (
                <span className="px-1 text-[10px] text-(--muted-fg)">{t("moreItems", { count: list.length - visible.length })}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
