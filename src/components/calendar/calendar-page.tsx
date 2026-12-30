"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";
import { useSessionAccess } from "@/components/session-access";
import { useEnsureLeadsSynced } from "@/hooks/use-ensure-leads-synced";
import { cn } from "@/lib/utils";
import {
  CALENDAR_VIEWS,
  computeRange,
  shiftAnchor,
  todayMadrid,
  type CalendarView,
} from "@/lib/events/calendar-dates";
import { canCreateEvents } from "@/lib/events/ui-access";
import { CalendarGrid } from "./calendar-views";
import { EventDialog, type EventDialogTarget } from "./event-dialog";
import { fetchCalendar, type CalendarItem } from "./event-api";

const KINDS = ["call", "meeting", "other", "follow_up"] as const;
type Kind = (typeof KINDS)[number];

export function CalendarPage() {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const { role, ready } = useSessionAccess();
  useEnsureLeadsSynced();
  const [view, setView] = useState<CalendarView>("month");
  const [anchor, setAnchor] = useState(() => todayMadrid());
  const [kinds, setKinds] = useState<Set<Kind>>(() => new Set(KINDS));
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<EventDialogTarget | null>(null);

  // Enlace profundo (?event=<uuid>&date=YYYY-MM-DD), p. ej. desde el aviso interno de una solicitud.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const date = params.get("date");
    const eventId = params.get("event");
    // Sincroniza con la URL (sistema externo) una sola vez al montar.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) setAnchor(date);
    if (eventId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) {
      setDialog({ kind: "event", id: eventId });
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const range = useMemo(() => computeRange(view, anchor), [view, anchor]);
  const canCreate = canCreateEvents(role);
  const kindsKey = [...kinds].sort().join(",");

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setFailed(false);
      if (kinds.size === 0) {
        setItems([]);
        setLoading(false);
        return;
      }
      try {
        const data = await fetchCalendar({
          from: range.fromIso,
          to: range.toIso,
          types: kinds.size === KINDS.length ? undefined : [...kinds],
        });
        if (!cancelled) setItems(data);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, range.fromIso, range.toIso, kindsKey, reload]);

  const toggleKind = useCallback((kind: Kind) => {
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }, []);

  const heading = useMemo(() => {
    const d = new Date(`${anchor}T12:00:00Z`);
    const opts: Intl.DateTimeFormatOptions =
      view === "month"
        ? { month: "long", year: "numeric", timeZone: "UTC" }
        : { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
    return new Intl.DateTimeFormat(locale, opts).format(d);
  }, [anchor, view, locale]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Topbar title={t("title")} subtitle={t("subtitle")} />
      <div className="flex flex-wrap items-center gap-2 border-b border-(--border) px-4 py-2">
        <Button size="iconSm" variant="ghost" aria-label={t("prev")} onClick={() => setAnchor((a) => shiftAnchor(view, a, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button size="iconSm" variant="ghost" aria-label={t("next")} onClick={() => setAnchor((a) => shiftAnchor(view, a, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAnchor(todayMadrid())}>{t("today")}</Button>
        <h2 className="mr-auto text-sm font-semibold capitalize" aria-live="polite" data-testid="calendar-heading">{heading}</h2>

        <div role="group" aria-label={t("viewsAria")} className="flex gap-1">
          {CALENDAR_VIEWS.map((v) => (
            <Button key={v} size="sm" variant={view === v ? "default" : "ghost"} aria-pressed={view === v} onClick={() => setView(v)}>
              {t(`views.${v}`)}
            </Button>
          ))}
        </div>
        {canCreate ? (
          <Button size="sm" onClick={() => setDialog({ kind: "create", date: anchor })}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("new")}
          </Button>
        ) : null}
      </div>

      <div role="group" aria-label={t("filtersAria")} className="flex flex-wrap gap-1.5 px-4 py-2">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kinds.has(k)}
            onClick={() => toggleKind(k)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
              kinds.has(k) ? "border-rojo bg-rojo/10 text-(--fg)" : "border-(--border) text-(--muted-fg)",
            )}
          >
            {t(`kinds.${k}`)}
          </button>
        ))}
        {ready && !canCreate ? <span className="ml-2 text-xs text-(--muted-fg)">{t("readOnlyNotice")}</span> : null}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="p-4 text-sm text-(--muted-fg)">{t("loading")}</p>
        ) : failed ? (
          <p role="alert" className="p-4 text-sm text-error">{t("loadError")}</p>
        ) : (
          <CalendarGrid
            view={view}
            days={range.days}
            anchor={anchor}
            items={items}
            onOpen={(id) => setDialog({ kind: "event", id })}
            onDayClick={canCreate ? (day) => setDialog({ kind: "create", date: day }) : undefined}
          />
        )}
      </div>

      <EventDialog target={dialog} onClose={() => setDialog(null)} onChanged={() => setReload((n) => n + 1)} />
    </div>
  );
}
