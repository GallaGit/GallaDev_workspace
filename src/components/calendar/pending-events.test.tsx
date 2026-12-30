import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { useUiStore } from "@/store/ui-store";
import type { Lead } from "@/lib/domain/lead";
import { CalendarPage } from "./calendar-page";
import { LeadEventsSection } from "./lead-events-section";
import { LEAD, ME, calendarEvent, eventRecord, stubCalendarFetch } from "./calendar-test-utils";

const access = vi.hoisted(() => ({ role: "Admin" as "Admin" | "Seller" | "Viewer" }));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/layout/topbar", () => ({ Topbar: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/hooks/use-ensure-leads-synced", () => ({ useEnsureLeadsSynced: () => ({}) }));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ role: access.role, userId: ME, ready: true, isVisitor: false }),
}));

const pending = eventRecord({
  id: "eeeeeeee-0000-4000-8000-0000000000aa",
  status: "pending",
  source: "landing",
  title: "Llamada web — Ana",
  bookingKind: "call",
  bookingFormat: "audio",
  bookingNotes: "Quiero hablar de facturación",
  meetingUrl: null,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T10:00:00Z") });
  access.role = "Admin";
  useUiStore.setState({ leads: [{ id: LEAD, companyName: "Acme", archived: false } as Lead] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("citas pending en /calendario", () => {
  it("etiqueta la cita, muestra formato y notas y aprueba", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending] });
    renderWithIntl(<CalendarPage />);
    expect((await screen.findByTestId("calendar-item-pending")).textContent).toContain("Pendiente de aprobar");
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    const detail = await screen.findByTestId("event-detail");
    expect(detail.textContent).toContain("Pendiente de aprobar");
    expect(screen.getByTestId("event-booking-format").textContent).toBe("Audio");
    expect(screen.getByTestId("event-booking-notes").textContent).toContain("facturación");

    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    await screen.findByTestId("approve-dialog");
    fireEvent.click(screen.getByRole("button", { name: "Aprobar y enviar correo" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Programada"));
    const patch = calls.find((c) => c.method === "PATCH");
    expect(patch?.body).toEqual({ status: "scheduled", meetingUrl: null });
  });

  it("el modal avisa del correo, precarga el enlace por defecto y es editable", async () => {
    const calls = stubCalendarFetch({
      items: [calendarEvent(pending)],
      events: [pending],
      defaultMeetingUrl: "https://whereby.com/sala-ociel",
      confirmation: { status: "sent" },
    });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    const input = (await screen.findByLabelText("Enlace de videollamada")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("https://whereby.com/sala-ociel"));
    expect(screen.getByTestId("approve-email-notice").textContent).toContain("correo");
    fireEvent.change(input, { target: { value: "https://meet.example.com/otra" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprobar y enviar correo" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Programada"));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
      status: "scheduled",
      meetingUrl: "https://meet.example.com/otra",
    });
  });

  it("enlace http se rechaza en el modal sin llamar al servidor", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending] });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    fireEvent.change(await screen.findByLabelText("Enlace de videollamada"), { target: { value: "http://x.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprobar y enviar correo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("https");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("si el correo no se pudo enviar, avisa claramente y mantiene la aprobación", async () => {
    const { toast } = await import("sonner");
    stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending], confirmation: { status: "failed", reason: "send-failed" } });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar y enviar correo" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Programada"));
    expect(vi.mocked(toast.error).mock.calls.at(-1)?.[0]).toContain("NO se pudo enviar");
  });

  it("cancelar una cita web programada: casilla «Avisar al cliente» marcada por defecto y enviada", async () => {
    const sched = eventRecord({
      id: "eeeeeeee-0000-4000-8000-0000000000dd",
      status: "scheduled",
      source: "landing",
      title: "Llamada web — Ana",
      meetingUrl: "https://whereby.com/sala",
    });
    const calls = stubCalendarFetch({ items: [calendarEvent(sched)], events: [sched], confirmation: { status: "sent" } });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    const box = screen.getByLabelText("Avisar al cliente por correo") as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cita" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Cancelada"));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "canceled", notifyClient: true });
  });

  it("desmarcar la casilla no avisa; citas internas (workspace) no la muestran", async () => {
    const sched = eventRecord({ id: "eeeeeeee-0000-4000-8000-0000000000de", status: "scheduled", source: "landing" });
    const calls = stubCalendarFetch({ items: [calendarEvent(sched)], events: [sched] });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByLabelText("Avisar al cliente por correo"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cita" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Cancelada"));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "canceled", notifyClient: false });
    cleanup();

    const internal = eventRecord({ id: "eeeeeeee-0000-4000-8000-0000000000df", status: "scheduled", source: "workspace", leadId: null });
    stubCalendarFetch({ items: [calendarEvent(internal)], events: [internal] });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    expect(screen.queryByTestId("notify-client-cancel")).toBeNull();
  });

  it("rechaza (pasa a cancelada)", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending] });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Cancelada"));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "canceled" });
  });

  it("Viewer no ve Aprobar ni Rechazar", async () => {
    access.role = "Viewer";
    stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending] });
    renderWithIntl(<CalendarPage />);
    fireEvent.click(await screen.findByTestId("calendar-item-event"));
    await screen.findByTestId("event-detail");
    expect(screen.queryByRole("button", { name: "Aprobar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rechazar" })).toBeNull();
  });
});

describe("citas pending en la ficha del lead", () => {
  it("muestra el estado pendiente y permite aprobar", async () => {
    stubCalendarFetch({ items: [calendarEvent(pending)], events: [pending] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    const row = await screen.findByTestId("lead-event-row");
    expect(row.textContent).toContain("Pendiente de aprobar");
    fireEvent.click(row);
    await screen.findByTestId("event-detail");
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar y enviar correo" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Programada"));
  });
});
