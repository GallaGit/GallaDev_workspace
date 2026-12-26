import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { useUiStore } from "@/store/ui-store";
import type { Lead } from "@/lib/domain/lead";
import { CalendarPage } from "./calendar-page";
import {
  ME,
  LEAD,
  OTHER,
  calendarEvent,
  eventRecord,
  followUp,
  stubCalendarFetch,
} from "./calendar-test-utils";

const access = vi.hoisted(() => ({
  role: "Admin" as "Admin" | "Seller" | "Viewer",
  userId: "11111111-1111-4111-8111-111111111111",
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/layout/topbar", () => ({ Topbar: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/hooks/use-ensure-leads-synced", () => ({ useEnsureLeadsSynced: () => ({}) }));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ role: access.role, userId: access.userId, ready: true, isVisitor: false }),
}));

const call = eventRecord({ id: "eeeeeeee-0000-4000-8000-000000000001" });
const internal = eventRecord({
  id: "eeeeeeee-0000-4000-8000-000000000002",
  leadId: null,
  title: "Reunión interna",
  type: "meeting",
  createdBy: OTHER,
});
const items = [calendarEvent(call), calendarEvent(internal), followUp];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T10:00:00Z") });
  access.role = "Admin";
  access.userId = ME;
  useUiStore.setState({
    leads: [{ id: LEAD, companyName: "Asesoría Mediterráneo", archived: false } as Lead],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openEvent(title: string) {
  fireEvent.click(await screen.findByText(new RegExp(title)));
  return await screen.findByTestId("event-detail");
}

describe("CalendarPage: vistas y datos", () => {
  it("pide el rango de Madrid del mes y pinta eventos y seguimientos con enlace al lead", async () => {
    const calls = stubCalendarFetch({ items, events: [call, internal] });
    renderWithIntl(<CalendarPage />);
    expect(await screen.findByTestId("calendar-month")).toBeTruthy();
    const url = new URL(calls[0].url, "http://x");
    expect(url.pathname).toBe("/api/calendar");
    expect(url.searchParams.get("from")).toBe("2026-11-29T23:00:00.000Z");
    expect(url.searchParams.get("to")).toBe("2027-01-03T23:00:00.000Z");
    expect(url.searchParams.get("types")).toBeNull();
    expect(screen.getAllByTestId("calendar-item-event")).toHaveLength(2);
    const fu = screen.getByTestId("calendar-item-follow-up");
    expect(fu.getAttribute("href")).toBe(`/leads?lead=${LEAD}`);
    expect(fu.textContent).toContain("Asesoría Mediterráneo");
  });

  it("cambia entre semana, día, agenda y mes", async () => {
    stubCalendarFetch({ items, events: [call] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    fireEvent.click(screen.getByRole("button", { name: "Semana" }));
    expect(await screen.findByTestId("calendar-week")).toBeTruthy();
    expect(screen.getAllByTestId("calendar-day")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Día" }));
    expect(await screen.findByTestId("calendar-day")).toBeTruthy();
    expect(screen.queryByTestId("calendar-week")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Agenda" }));
    expect(await screen.findByTestId("calendar-agenda")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mes" }));
    expect(await screen.findByTestId("calendar-month")).toBeTruthy();
  });

  it("navega con anterior/siguiente/hoy", async () => {
    const calls = stubCalendarFetch({ items: [] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    expect(screen.getByTestId("calendar-heading").textContent).toMatch(/diciembre de 2026/);
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await waitFor(() => expect(screen.getByTestId("calendar-heading").textContent).toMatch(/enero de 2027/));
    fireEvent.click(screen.getByRole("button", { name: "Hoy" }));
    await waitFor(() => expect(screen.getByTestId("calendar-heading").textContent).toMatch(/diciembre de 2026/));
    expect(calls.length).toBeGreaterThanOrEqual(3);
  });

  it("agenda lista solo los días con elementos", async () => {
    stubCalendarFetch({ items, events: [call] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    fireEvent.click(screen.getByRole("button", { name: "Agenda" }));
    const agenda = await screen.findByTestId("calendar-agenda");
    expect(within(agenda).getAllByRole("heading", { level: 3 })).toHaveLength(2);
  });

  it("filtros por tipo piden `types` a la API y ocultan seguimientos", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(call)] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    fireEvent.click(screen.getByRole("button", { name: "Seguimiento" }));
    await waitFor(() => {
      const last = new URL(calls.at(-1)!.url, "http://x");
      expect(last.searchParams.get("types")).toBe("call,meeting,other");
    });
    expect(screen.getByRole("button", { name: "Seguimiento" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("muestra error si la API falla", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "x" }), { status: 500, headers: { "Content-Type": "application/json" } })));
    renderWithIntl(<CalendarPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/No se pudo cargar/);
  });
});

describe("CalendarPage: permisos de UI", () => {
  it("Viewer solo consulta: sin «Nueva cita» ni acciones de escritura", async () => {
    access.role = "Viewer";
    stubCalendarFetch({ items, events: [call] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    expect(screen.queryByRole("button", { name: /Nueva cita/ })).toBeNull();
    expect(screen.getByText(/Solo consulta/)).toBeTruthy();
    const detail = await openEvent("Llamada inicial");
    expect(within(detail).queryByRole("button", { name: "Editar" })).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Borrar" })).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Marcar como hecha" })).toBeNull();
    expect(within(detail).getByRole("link", { name: "Abrir enlace" }).getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("Seller no edita una reunión interna creada por otra persona", async () => {
    access.role = "Seller";
    stubCalendarFetch({ items, events: [call, internal] });
    renderWithIntl(<CalendarPage />);
    const detail = await openEvent("Reunión interna");
    expect(within(detail).queryByRole("button", { name: "Editar" })).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Borrar" })).toBeNull();
  });

  it("Seller sí edita una interna propia y los eventos de sus leads", async () => {
    access.role = "Seller";
    const own = { ...internal, createdBy: ME };
    stubCalendarFetch({ items: [calendarEvent(own)], events: [own] });
    renderWithIntl(<CalendarPage />);
    const detail = await openEvent("Reunión interna");
    expect(within(detail).getByRole("button", { name: "Editar" })).toBeTruthy();
    expect(within(detail).getByRole("button", { name: "Borrar" })).toBeTruthy();
  });
});

describe("CalendarPage: alta, edición, estado y borrado", () => {
  it("crea una reunión interna con hora de Madrid convertida a UTC", async () => {
    const calls = stubCalendarFetch({ items: [] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    fireEvent.click(screen.getByRole("button", { name: /Nueva cita/ }));
    const form = await screen.findByTestId("event-form");
    fireEvent.change(within(form).getByLabelText("Título"), { target: { value: "Kickoff" } });
    fireEvent.change(within(form).getByLabelText("Tipo"), { target: { value: "meeting" } });
    fireEvent.change(within(form).getByLabelText("Fecha de inicio"), { target: { value: "2026-12-30" } });
    fireEvent.change(within(form).getByLabelText("Hora de inicio"), { target: { value: "10:00" } });
    fireEvent.change(within(form).getByLabelText("Fecha de fin"), { target: { value: "2026-12-30" } });
    fireEvent.change(within(form).getByLabelText("Hora de fin"), { target: { value: "11:00" } });
    fireEvent.change(within(form).getByLabelText(/Enlace/), { target: { value: "https://meet.example.com/x" } });
    fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({
      leadId: null,
      type: "meeting",
      title: "Kickoff",
      startsAt: "2026-12-30T09:00:00.000Z",
      endsAt: "2026-12-30T10:00:00.000Z",
      meetingUrl: "https://meet.example.com/x",
    });
    expect(await screen.findByTestId("event-detail")).toBeTruthy();
  });

  it("crea una cita vinculada a un lead elegido", async () => {
    const calls = stubCalendarFetch({ items: [] });
    renderWithIntl(<CalendarPage />);
    await screen.findByTestId("calendar-month");
    fireEvent.click(screen.getByRole("button", { name: /Nueva cita/ }));
    const form = await screen.findByTestId("event-form");
    fireEvent.change(within(form).getByLabelText("Título"), { target: { value: "Demo" } });
    fireEvent.change(within(form).getByLabelText("Lead"), { target: { value: LEAD } });
    fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect((calls.find((c) => c.method === "POST")!.body as { leadId: string }).leadId).toBe(LEAD);
  });

  it("edita título y hora con PATCH", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(call)], events: [call] });
    renderWithIntl(<CalendarPage />);
    const detail = await openEvent("Llamada inicial");
    fireEvent.click(within(detail).getByRole("button", { name: "Editar" }));
    const form = await screen.findByTestId("event-form");
    expect((within(form).getByLabelText("Hora de inicio") as HTMLInputElement).value).toBe("10:00");
    expect((within(form).getByLabelText("Lead") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText("Título"), { target: { value: "Llamada de seguimiento" } });
    fireEvent.change(within(form).getByLabelText("Hora de inicio"), { target: { value: "12:00" } });
    fireEvent.change(within(form).getByLabelText("Hora de fin"), { target: { value: "12:30" } });
    fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({
      title: "Llamada de seguimiento",
      startsAt: "2026-12-30T11:00:00.000Z",
      endsAt: "2026-12-30T11:30:00.000Z",
    });
    expect((await screen.findByTestId("event-detail")).textContent).toContain("Llamada de seguimiento");
  });

  it("marca como hecha con nota de resultado", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(call)], events: [call] });
    renderWithIntl(<CalendarPage />);
    const detail = await openEvent("Llamada inicial");
    expect(within(detail).getByTestId("event-status").textContent).toBe("Programada");
    fireEvent.click(within(detail).getByRole("button", { name: "Marcar como hecha" }));
    fireEvent.change(within(detail).getByLabelText(/Nota de resultado/), { target: { value: "Pide presupuesto" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Confirmar hecha" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ status: "done", outcomeNote: "Pide presupuesto" });
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Hecha"));
    expect(screen.getByText("Pide presupuesto")).toBeTruthy();
  });

  it("cancela, y borra con confirmación", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(call)], events: [call] });
    renderWithIntl(<CalendarPage />);
    const detail = await openEvent("Llamada inicial");
    fireEvent.click(within(detail).getByRole("button", { name: "Cancelar cita" }));
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Cancelada"));
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ status: "canceled" });

    fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar borrado" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    await waitFor(() => expect(screen.queryByTestId("event-detail")).toBeNull());
  });

  it("gestiona asistentes", async () => {
    const calls = stubCalendarFetch({
      items: [calendarEvent(call)],
      events: [call],
      assignable: [
        { id: ME, role: "Admin", label: "yo@x.test" },
        { id: OTHER, role: "Seller", label: "otro@x.test" },
      ],
    });
    renderWithIntl(<CalendarPage />);
    await openEvent("Llamada inicial");
    const other = await screen.findByLabelText("otro@x.test");
    expect(screen.getByLabelText("Tú")).toBeTruthy();
    fireEvent.click(other);
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistentes" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ userIds: [OTHER] });
  });
});
