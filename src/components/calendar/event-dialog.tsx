"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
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
import { EVENT_TYPES, type EventStatus, type EventType } from "@/lib/domain/event";
import { madridParts, madridToIso } from "@/lib/events/calendar-dates";
import { parseHttpsMeetingUrl } from "@/lib/email/booking-confirmation-email";
import { canEditEventInUi } from "@/lib/events/ui-access";
import {
  createEventRequest,
  deleteEventRequest,
  fetchAssignable,
  fetchDefaultMeetingUrl,
  fetchEvent,
  patchEventRequest,
  putAttendees,
  type AssignableUser,
  type EventRecord,
} from "./event-api";

export type EventDialogTarget =
  | { kind: "create"; date: string; leadId?: string | null }
  | { kind: "event"; id: string };

const selectClass =
  "flex h-9 w-full rounded-md border border-gris-300 bg-blanco px-3 text-sm text-grafito dark:border-gris-600 dark:bg-gris-800 dark:text-gris-100";

type ClientEmailOutcome = Awaited<ReturnType<typeof patchEventRequest>>["confirmation"];

/** Avisa del resultado del correo al cliente tras cancelar/reprogramar. */
function toastClientEmail(
  t: (key: string) => string,
  outcome: ClientEmailOutcome | undefined,
) {
  if (!outcome) return;
  if (outcome.status === "sent") {
    toast.success(t("clientEmail.sent"));
    return;
  }
  const key = outcome.status === "skipped" ? outcome.reason : "failed";
  (key === "demo" ? toast.success : toast.error)(t(`clientEmail.${key}`));
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

export function EventDialog({
  target,
  onClose,
  onChanged,
}: {
  target: EventDialogTarget | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      {target ? (
        <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
          <EventDialogBody key={target.kind === "event" ? target.id : "create"} target={target} onClose={onClose} onChanged={onChanged} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function EventDialogBody({
  target,
  onClose,
  onChanged,
}: {
  target: EventDialogTarget;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("calendar");
  const { role, userId } = useSessionAccess();
  const [event, setEvent] = useState<EventRecord | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(target.kind === "create");

  useEffect(() => {
    if (target.kind !== "event") return;
    let cancelled = false;
    fetchEvent(target.id)
      .then((e) => !cancelled && setEvent(e))
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [target]);

  const canWrite = event ? canEditEventInUi(role, userId, event) : false;

  const afterChange = useCallback(
    (next: EventRecord | null) => {
      if (next) setEvent(next);
      onChanged();
    },
    [onChanged],
  );

  if (target.kind === "event" && !event) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{loadFailed ? t("detail.loadError") : t("loading")}</DialogDescription>
        </DialogHeader>
        {loadFailed ? <p role="alert" className="text-sm text-error">{t("detail.loadError")}</p> : null}
      </>
    );
  }

  if (editing) {
    return (
      <EventForm
        event={event}
        createDate={target.kind === "create" ? target.date : null}
        lockedLeadId={target.kind === "create" ? (target.leadId ?? null) : null}
        onCancel={() => (event ? setEditing(false) : onClose())}
        onSaved={(saved) => {
          afterChange(saved);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <EventDetail
      event={event!}
      canWrite={canWrite}
      onEdit={() => setEditing(true)}
      onChanged={afterChange}
      onClose={onClose}
    />
  );
}

function EventForm({
  event,
  createDate,
  lockedLeadId,
  onCancel,
  onSaved,
}: {
  event: EventRecord | null;
  createDate: string | null;
  lockedLeadId: string | null;
  onCancel: () => void;
  onSaved: (event: EventRecord) => void;
}) {
  const t = useTranslations("calendar");
  const leads = useUiStore((s) => s.leads);
  const start = event ? madridParts(event.startsAt) : { date: createDate ?? "", time: "10:00" };
  const end = event ? madridParts(event.endsAt) : { date: createDate ?? "", time: "10:30" };
  const [title, setTitle] = useState(event?.title ?? "");
  const [type, setType] = useState<EventType>(event?.type ?? "call");
  const [startDate, setStartDate] = useState(start.date);
  const [startTime, setStartTime] = useState(start.time);
  const [endDate, setEndDate] = useState(end.date);
  const [endTime, setEndTime] = useState(end.time);
  const [meetingUrl, setMeetingUrl] = useState(event?.meetingUrl ?? "");
  const [leadId, setLeadId] = useState<string>(event?.leadId ?? lockedLeadId ?? "");
  const [notifyClient, setNotifyClient] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leadOptions = useMemo(
    () =>
      leads
        .filter((l) => !l.archived)
        .map((l) => ({ id: l.id, name: l.companyName }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [leads],
  );
  const leadLocked = event !== null || lockedLeadId !== null;
  const leadName = leadOptions.find((l) => l.id === leadId)?.name;
  const canNotify = event?.status === "scheduled" && event.source === "landing" && event.leadId !== null;
  const timesChanged =
    event !== null &&
    (Date.parse(madridToIso(startDate, startTime)) !== Date.parse(event.startsAt) ||
      Date.parse(madridToIso(endDate, endTime)) !== Date.parse(event.endsAt));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError(t("form.saveError"));
      return;
    }
    const startsAt = madridToIso(startDate, startTime);
    const endsAt = madridToIso(endDate, endTime);
    if (Date.parse(endsAt) < Date.parse(startsAt)) {
      setError(t("form.saveError"));
      return;
    }
    setSaving(true);
    try {
      if (event) {
        const res = await patchEventRequest(event.id, {
          title: title.trim(),
          type,
          startsAt,
          endsAt,
          meetingUrl: meetingUrl.trim() || null,
          ...(canNotify && timesChanged ? { notifyClient } : {}),
        });
        toast.success(t("form.saved"));
        if (canNotify && timesChanged && notifyClient) toastClientEmail(t, res.confirmation);
        onSaved(res.event);
      } else {
        const created = await createEventRequest({
          leadId: leadId || null,
          type,
          title: title.trim(),
          startsAt,
          endsAt,
          meetingUrl: meetingUrl.trim() || null,
        });
        toast.success(t("form.created"));
        onSaved(created);
      }
    } catch (err) {
      setError(errorMessage(err, t("form.saveError")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="event-form">
      <DialogHeader>
        <DialogTitle>{event ? t("form.editTitle") : t("form.createTitle")}</DialogTitle>
        <DialogDescription>{t("timezoneFixed")}</DialogDescription>
      </DialogHeader>
      <Input label={t("form.title")} value={title} maxLength={160} required onChange={(e) => setTitle(e.target.value)} />
      <div>
        <label htmlFor="event-type" className="mb-1.5 block text-sm font-medium">{t("form.type")}</label>
        <select id="event-type" className={selectClass} value={type} onChange={(e) => setType(e.target.value as EventType)}>
          {EVENT_TYPES.map((v) => (
            <option key={v} value={v}>{t(`kinds.${v}`)}</option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t("form.startDate")} id="event-start-date" type="date" value={startDate} required onChange={(e) => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} />
        <Input label={t("form.startTime")} id="event-start-time" type="time" value={startTime} required onChange={(e) => setStartTime(e.target.value)} />
        <Input label={t("form.endDate")} id="event-end-date" type="date" value={endDate} required onChange={(e) => setEndDate(e.target.value)} />
        <Input label={t("form.endTime")} id="event-end-time" type="time" value={endTime} required onChange={(e) => setEndTime(e.target.value)} />
      </div>
      <Input label={t("form.meetingUrl")} id="event-url" type="url" value={meetingUrl} placeholder="https://" onChange={(e) => setMeetingUrl(e.target.value)} />
      <div>
        <label htmlFor="event-lead" className="mb-1.5 block text-sm font-medium">{t("form.lead")}</label>
        <select id="event-lead" className={selectClass} value={leadId} disabled={leadLocked} onChange={(e) => setLeadId(e.target.value)}>
          <option value="">{t("form.internal")}</option>
          {leadId && !leadName ? <option value={leadId}>{t("detail.lead")}</option> : null}
          {leadOptions.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
      </div>
      {canNotify && timesChanged ? (
        <label className="flex items-center gap-2 text-sm" data-testid="notify-client-reschedule">
          <input type="checkbox" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} />
          {t("notifyClient")}
        </label>
      ) : null}
      {!event ? <p className="text-xs text-(--muted-fg)">{t("form.attendeesAfterCreate")}</p> : null}
      {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>{t("form.cancel")}</Button>
        <Button type="submit" disabled={saving}>{saving ? t("form.saving") : t("form.save")}</Button>
      </DialogFooter>
    </form>
  );
}

function EventDetail({
  event,
  canWrite,
  onEdit,
  onChanged,
  onClose,
}: {
  event: EventRecord;
  canWrite: boolean;
  onEdit: () => void;
  onChanged: (event: EventRecord | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations("calendar");
  const leads = useUiStore((s) => s.leads);
  const [busy, setBusy] = useState(false);
  const [markingDone, setMarkingDone] = useState(false);
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [approving, setApproving] = useState(false);
  const [notifyClient, setNotifyClient] = useState(true);
  const canNotifyCancel = event.status === "scheduled" && event.source === "landing" && event.leadId !== null;

  const start = madridParts(event.startsAt);
  const end = madridParts(event.endsAt);
  const when =
    start.date === end.date
      ? `${start.date} ${start.time}–${end.time}`
      : `${start.date} ${start.time} → ${end.date} ${end.time}`;
  const leadName = event.leadId
    ? (leads.find((l) => l.id === event.leadId)?.companyName ?? t("detail.lead"))
    : t("detail.internalMeeting");

  async function setStatus(status: EventStatus, outcomeNote?: string, notify?: boolean) {
    setBusy(true);
    try {
      const res = await patchEventRequest(event.id, {
        status,
        ...(outcomeNote !== undefined ? { outcomeNote: outcomeNote.trim() || null } : {}),
        ...(notify !== undefined ? { notifyClient: notify } : {}),
      });
      toast.success(t("statusActions.updated"));
      if (res.activityRecorded === false) toast.error(t("statusActions.activityFailed"));
      if (notify) toastClientEmail(t, res.confirmation);
      setMarkingDone(false);
      setNote("");
      onChanged(res.event);
    } catch (e) {
      toast.error(errorMessage(e, t("statusActions.updateError")));
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    setBusy(true);
    try {
      const res = await patchEventRequest(event.id, { status: "canceled" });
      toast.success(t("statusActions.rejected"));
      onChanged(res.event);
    } catch (e) {
      toast.error(errorMessage(e, t("statusActions.updateError")));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteEventRequest(event.id);
      toast.success(t("detail.deleted"));
      onChanged(null);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e, t("detail.deleteError")));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="event-detail">
      <DialogHeader>
        <DialogTitle>{event.title}</DialogTitle>
        <DialogDescription>
          {t(`kinds.${event.type}`)} · <span data-testid="event-status">{t(`status.${event.status}`)}</span>
          {!canWrite ? ` · ${t("detail.readOnly")}` : ""}
        </DialogDescription>
      </DialogHeader>
      <dl className="space-y-2 text-sm">
        <div><dt className="text-xs text-(--muted-fg)">{t("detail.when")}</dt><dd>{when} · {t("timezoneFixed")}</dd></div>
        <div><dt className="text-xs text-(--muted-fg)">{t("detail.lead")}</dt><dd>{leadName}</dd></div>
        {event.meetingUrl ? (
          <div>
            <dt className="text-xs text-(--muted-fg)">{t("detail.videoLink")}</dt>
            <dd>
              <a href={event.meetingUrl} target="_blank" rel="noopener noreferrer" className="text-rojo hover:underline">{t("detail.link")}</a>
            </dd>
          </div>
        ) : null}
        {event.source === "landing" ? (
          <>
            {event.bookingFormat ? (
              <div><dt className="text-xs text-(--muted-fg)">{t("booking.format")}</dt><dd data-testid="event-booking-format">{t(`booking.formats.${event.bookingFormat}`)}</dd></div>
            ) : null}
            {event.bookingNotes ? (
              <div><dt className="text-xs text-(--muted-fg)">{t("booking.notes")}</dt><dd className="whitespace-pre-wrap" data-testid="event-booking-notes">{event.bookingNotes}</dd></div>
            ) : null}
          </>
        ) : null}
        {event.outcomeNote ? (
          <div><dt className="text-xs text-(--muted-fg)">{t("detail.outcome")}</dt><dd className="whitespace-pre-wrap">{event.outcomeNote}</dd></div>
        ) : null}
      </dl>

      {canWrite ? (
        <section aria-label={t("statusActions.label")} className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-(--muted-fg)">{t("statusActions.label")}</h3>
          {event.status === "pending" ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="success" disabled={busy} onClick={() => setApproving(true)}>{t("statusActions.approve")}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void reject()}>{t("statusActions.reject")}</Button>
            </div>
          ) : markingDone ? (
            <div className="space-y-2">
              <Textarea label={t("statusActions.noteLabel")} id="event-outcome" value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => void setStatus("done", note)}>{t("statusActions.confirmDone")}</Button>
                <Button size="sm" variant="ghost" onClick={() => setMarkingDone(false)}>{t("form.cancel")}</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {canNotifyCancel ? (
                <label className="flex basis-full items-center gap-2 text-sm" data-testid="notify-client-cancel">
                  <input type="checkbox" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} />
                  {t("notifyClient")}
                </label>
              ) : null}
              {event.status !== "done" ? <Button size="sm" variant="success" disabled={busy} onClick={() => setMarkingDone(true)}>{t("statusActions.markDone")}</Button> : null}
              {event.status !== "canceled" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void setStatus("canceled", undefined, canNotifyCancel ? notifyClient : undefined)}>{t("statusActions.cancel")}</Button> : null}
              {event.status !== "no_show" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void setStatus("no_show")}>{t("statusActions.noShow")}</Button> : null}
              {event.status !== "scheduled" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus("scheduled")}>{t("statusActions.reschedule")}</Button> : null}
            </div>
          )}
        </section>
      ) : null}

      <AttendeesSection event={event} canWrite={canWrite} onChanged={onChanged} />

      {approving ? (
        <ApproveDialog
          event={event}
          onClose={() => setApproving(false)}
          onApproved={(next) => {
            setApproving(false);
            onChanged(next);
          }}
        />
      ) : null}

      <DialogFooter>
        {canWrite ? (
          <>
            {confirmDelete ? (
              <Button variant="destructive" disabled={busy} onClick={() => void remove()}>{t("detail.confirmDelete")}</Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>{t("detail.delete")}</Button>
            )}
            <Button variant="outline" onClick={onEdit}>{t("detail.edit")}</Button>
          </>
        ) : null}
        <Button variant="secondary" onClick={onClose}>{t("detail.close")}</Button>
      </DialogFooter>
    </div>
  );
}

function ApproveDialog({
  event,
  onClose,
  onApproved,
}: {
  event: EventRecord;
  onClose: () => void;
  onApproved: (event: EventRecord) => void;
}) {
  const t = useTranslations("calendar");
  const [url, setUrl] = useState(event.meetingUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (event.meetingUrl) return;
    let cancelled = false;
    fetchDefaultMeetingUrl()
      .then((def) => {
        if (!cancelled && def) setUrl((cur) => (cur === "" ? def : cur));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [event.meetingUrl]);

  async function confirm() {
    const trimmed = url.trim();
    if (trimmed && !parseHttpsMeetingUrl(trimmed)) {
      setError(t("approveDialog.invalidUrl"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await patchEventRequest(event.id, {
        status: "scheduled",
        meetingUrl: trimmed || null,
      });
      const outcome = res.confirmation;
      if (!outcome || outcome.status === "sent") {
        toast.success(t("confirmation.sent"));
      } else {
        const key = outcome.status === "skipped" ? outcome.reason : "failed";
        (key === "demo" ? toast.success : toast.error)(t(`confirmation.${key}`));
      }
      onApproved(res.event);
    } catch (e) {
      const msg = errorMessage(e, t("statusActions.updateError"));
      setError(msg);
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (!open && !saving ? onClose() : undefined)}>
      <DialogContent size="md" data-testid="approve-dialog">
        <DialogHeader>
          <DialogTitle>{t("approveDialog.title")}</DialogTitle>
          <DialogDescription>{t("approveDialog.description")}</DialogDescription>
        </DialogHeader>
        <Input
          label={t("approveDialog.link")}
          id="approve-meeting-url"
          type="url"
          value={url}
          placeholder="https://"
          maxLength={2000}
          onChange={(e) => setUrl(e.target.value)}
        />
        <p className="text-xs text-(--muted-fg)">{t("approveDialog.linkHint")}</p>
        <p className="text-sm font-medium" data-testid="approve-email-notice">{t("approveDialog.emailNotice")}</p>
        {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>{t("approveDialog.cancel")}</Button>
          <Button type="button" variant="success" disabled={saving} onClick={() => void confirm()}>
            {saving ? t("approveDialog.confirming") : t("approveDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AttendeesSection({
  event,
  canWrite,
  onChanged,
}: {
  event: EventRecord;
  canWrite: boolean;
  onChanged: (event: EventRecord | null) => void;
}) {
  const t = useTranslations("calendar.attendees");
  const { userId } = useSessionAccess();
  const [users, setUsers] = useState<AssignableUser[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string[]>(event.attendeeIds);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!canWrite) return;
    let cancelled = false;
    fetchAssignable(event.id)
      .then((u) => !cancelled && setUsers(u))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [canWrite, event.id]);

  function label(u: AssignableUser): string {
    if (u.id === userId) return t("you");
    return u.label ?? t("unnamed", { role: u.role === "Admin" ? t("adminRole") : t("sellerRole") });
  }

  async function save() {
    setSaving(true);
    try {
      const updated = await putAttendees(event.id, selected);
      toast.success(t("saved"));
      onChanged(updated);
    } catch (e) {
      toast.error(errorMessage(e, t("saveError")));
    } finally {
      setSaving(false);
    }
  }

  if (!canWrite) {
    return (
      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-(--muted-fg)">{t("title")}</h3>
        <p className="text-sm">{event.attendeeIds.length === 0 ? t("none") : event.attendeeIds.length}</p>
      </section>
    );
  }

  return (
    <section aria-label={t("title")} className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-(--muted-fg)">{t("title")}</h3>
      {failed ? <p role="alert" className="text-sm text-error">{t("loadError")}</p> : null}
      {users && users.length === 0 ? <p className="text-sm">{t("none")}</p> : null}
      <ul className="space-y-1">
        {(users ?? []).map((u) => (
          <li key={u.id}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.includes(u.id)}
                onChange={(e) =>
                  setSelected((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))
                }
              />
              {label(u)}
            </label>
          </li>
        ))}
      </ul>
      {users && users.length > 0 ? (
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void save()}>{t("save")}</Button>
      ) : null}
    </section>
  );
}
