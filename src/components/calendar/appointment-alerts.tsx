"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Minus, Video, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionAccess } from "@/components/session-access";
import { useUiStore } from "@/store/ui-store";
import { madridParts } from "@/lib/events/calendar-dates";
import { fetchCalendar, type CalendarItem } from "./event-api";

type EventItem = Extract<CalendarItem, { kind: "event" }>;

export const ALERT_LEAD_MS = 10 * 60_000;
/** Pasado el inicio, el aviso se retira solo a los 5 min. */
export const ALERT_GRACE_MS = 5 * 60_000;
const POLL_MS = 5 * 60_000;
const LOOKAHEAD_MS = 60 * 60_000;
export const DISMISSED_KEY = "gdw:appointment-alerts:dismissed";

export function readDismissed(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function writeDismissed(map: Record<string, number>) {
  try {
    const cutoff = Date.now() - 2 * 86_400_000;
    const pruned = Object.fromEntries(Object.entries(map).filter(([, at]) => at > cutoff));
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(pruned));
  } catch {
    /* sin almacenamiento: solo se pierde la memoria entre recargas */
  }
}

/** Citas propias programadas que empiezan en ≤10 min (o empezaron hace <5), sin descartar. */
export function activeAlerts(
  items: readonly CalendarItem[],
  now: number,
  dismissed: Record<string, number>,
): EventItem[] {
  return items
    .filter((i): i is EventItem => i.kind === "event")
    .filter((e) => {
      if (e.status !== "scheduled" || !e.mine || dismissed[e.id]) return false;
      const start = Date.parse(e.startsAt);
      return start - now <= ALERT_LEAD_MS && now - start < ALERT_GRACE_MS;
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Aviso 10 minutos antes de cada cita propia (Admin/Seller): modal y, al
 * cerrarlo o minimizarlo, widget flotante con cuenta atrás. Se monta en el
 * layout, así sobrevive a la navegación. Consulta el calendario cada 5 min.
 */
export function AppointmentAlerts() {
  const t = useTranslations("calendar.alert");
  const { role, ready, isVisitor } = useSessionAccess();
  const leads = useUiStore((s) => s.leads);
  const enabled = ready && !isVisitor && (role === "Admin" || role === "Seller");
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [dismissed, setDismissed] = useState<Record<string, number>>(() =>
    typeof window === "undefined" ? {} : readDismissed(),
  );
  const [minimized, setMinimized] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function load() {
      try {
        const t0 = Date.now();
        const data = await fetchCalendar({
          from: new Date(t0 - ALERT_GRACE_MS).toISOString(),
          to: new Date(t0 + LOOKAHEAD_MS).toISOString(),
          types: ["call", "meeting", "other"],
        });
        if (!cancelled) setItems(data);
      } catch {
        /* silencioso: se reintenta en el siguiente ciclo */
      }
    }
    void load();
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [enabled]);

  const alerts = useMemo(() => activeAlerts(items, now, dismissed), [items, now, dismissed]);
  const hasUpcoming = useMemo(
    () =>
      items.some(
        (i) => i.kind === "event" && i.status === "scheduled" && i.mine && Date.parse(i.startsAt) - now > 0,
      ),
    [items, now],
  );

  // Un tic por segundo solo mientras hay algo que mostrar; si no, uno por minuto.
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => setNow(Date.now()), alerts.length > 0 ? 1000 : hasUpcoming ? 15_000 : 60_000);
    return () => window.clearInterval(id);
  }, [enabled, alerts.length, hasUpcoming]);

  const dismiss = useCallback((id: string) => {
    setDismissed((prev) => {
      const next = { ...prev, [id]: Date.now() };
      writeDismissed(next);
      return next;
    });
  }, []);
  const minimize = useCallback((id: string) => setMinimized((prev) => new Set(prev).add(id)), []);
  const expand = useCallback(
    (id: string) =>
      setMinimized((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      }),
    [],
  );

  if (!enabled || alerts.length === 0) return null;

  const nameOf = (e: EventItem) =>
    (e.leadId ? leads.find((l) => l.id === e.leadId)?.companyName : undefined) ?? e.title;
  const open = alerts.find((a) => !minimized.has(a.id)) ?? null;
  const floating = alerts.filter((a) => minimized.has(a.id));

  return (
    <>
      {open ? (
        <Dialog open onOpenChange={(o) => (!o ? minimize(open.id) : undefined)}>
          <DialogContent size="sm" data-testid="appointment-alert-modal">
            <DialogHeader>
              <DialogTitle>{t("title")}</DialogTitle>
              <DialogDescription>
                {Date.parse(open.startsAt) > now
                  ? t("startsIn", { time: formatCountdown(Date.parse(open.startsAt) - now) })
                  : t("startedNow")}
              </DialogDescription>
            </DialogHeader>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-(--muted-fg)">{t("time")}</dt>
                <dd data-testid="appointment-alert-time">{madridParts(open.startsAt).time}</dd>
              </div>
              <div>
                <dt className="text-xs text-(--muted-fg)">{t("client")}</dt>
                <dd data-testid="appointment-alert-name">{nameOf(open)}</dd>
              </div>
            </dl>
            <DialogFooter>
              <Button variant="ghost" onClick={() => minimize(open.id)}>
                <Minus className="h-4 w-4" aria-hidden="true" />
                {t("minimize")}
              </Button>
              {open.meetingUrl ? (
                <a
                  href={open.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "success" })}
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  {t("openVideo")}
                </a>
              ) : (
                <span className="text-xs text-(--muted-fg)">{t("noLink")}</span>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {floating.length > 0 ? (
        <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2" data-testid="appointment-alert-widgets">
          {floating.map((a) => (
            <div
              key={a.id}
              className="flex items-center gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-sm shadow-lg"
              data-testid="appointment-alert-widget"
            >
              <button type="button" className="text-left" onClick={() => expand(a.id)} aria-label={t("expand")}>
                <span className="block max-w-48 truncate font-medium">{nameOf(a)}</span>
                <span className="block text-xs text-(--muted-fg)" data-testid="appointment-alert-countdown">
                  {Date.parse(a.startsAt) > now ? formatCountdown(Date.parse(a.startsAt) - now) : t("startedNow")}
                </span>
              </button>
              <button
                type="button"
                className="ml-1 rounded p-1 text-(--muted-fg) hover:bg-black/5"
                onClick={() => dismiss(a.id)}
                aria-label={t("dismiss")}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
