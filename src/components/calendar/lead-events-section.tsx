"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useSessionAccess } from "@/components/session-access";
import { madridParts, todayMadrid } from "@/lib/events/calendar-dates";
import { canCreateEvents } from "@/lib/events/ui-access";
import { EventDialog, type EventDialogTarget } from "./event-dialog";
import { fetchCalendar, type CalendarItem } from "./event-api";

const WINDOW_DAYS = 180;

type EventItem = Extract<CalendarItem, { kind: "event" }>;

/**
 * Bloque «Citas» de la ficha del lead: eventos de ±180 días vinculados al
 * lead, alta de una cita ya vinculada y cambio de estado desde el detalle.
 * Solo se monta para sesiones con rol (no visitantes).
 */
export function LeadEventsSection({ leadId }: { leadId: string }) {
  const t = useTranslations("calendar");
  const { role } = useSessionAccess();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<EventDialogTarget | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setFailed(false);
      try {
        const now = Date.now();
        const items = await fetchCalendar({
          from: new Date(now - WINDOW_DAYS * 86_400_000).toISOString(),
          to: new Date(now + WINDOW_DAYS * 86_400_000).toISOString(),
          leadId,
        });
        if (cancelled) return;
        setEvents(
          items
            .filter((i): i is EventItem => i.kind === "event")
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
        );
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
  }, [leadId, reload]);

  const onChanged = useCallback(() => setReload((n) => n + 1), []);

  return (
    <section data-testid="lead-events-section">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-(--muted-fg)">{t("leadBlock.title")}</h3>
        {canCreateEvents(role) ? (
          <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "create", date: todayMadrid(), leadId })}>
            {t("leadBlock.new")}
          </Button>
        ) : null}
      </div>
      {loading ? (
        <p className="text-[12px] text-(--muted-fg)">{t("leadBlock.loading")}</p>
      ) : failed ? (
        <p role="alert" className="text-[12px] text-(--muted-fg)">{t("leadBlock.loadError")}</p>
      ) : events.length === 0 ? (
        <p className="text-[12px] text-(--muted-fg)">{t("leadBlock.empty")}</p>
      ) : (
        <ul className="space-y-1.5">
          {events.map((e) => {
            const { date, time } = madridParts(e.startsAt);
            return (
              <li key={e.id}>
                <button
                  type="button"
                  data-testid="lead-event-row"
                  onClick={() => setDialog({ kind: "event", id: e.id })}
                  className="flex w-full items-center gap-2 rounded-md border border-(--border) px-2 py-1.5 text-left text-[12.5px] hover:bg-muted"
                >
                  <span className="tabular-nums text-(--muted-fg)">{date} {time}</span>
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <span className="text-[10px] text-(--muted-fg)">{t(`status.${e.status}`)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <EventDialog target={dialog} onClose={() => setDialog(null)} onChanged={onChanged} />
    </section>
  );
}
