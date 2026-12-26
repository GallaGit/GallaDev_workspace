import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { useUiStore } from "@/store/ui-store";
import type { Lead } from "@/lib/domain/lead";
import { LeadEventsSection } from "./lead-events-section";
import { LEAD, ME, calendarEvent, eventRecord, stubCalendarFetch } from "./calendar-test-utils";

const access = vi.hoisted(() => ({ role: "Seller" as "Admin" | "Seller" | "Viewer" }));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ role: access.role, userId: "11111111-1111-4111-8111-111111111111", ready: true, isVisitor: false }),
}));

const rec = eventRecord();

beforeEach(() => {
  access.role = "Seller";
  useUiStore.setState({ leads: [{ id: LEAD, companyName: "Asesoría Mediterráneo", archived: false } as Lead] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LeadEventsSection", () => {
  it("lista las citas del lead pidiendo solo ese lead", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(rec)], events: [rec] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    const rows = await screen.findAllByTestId("lead-event-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Llamada inicial");
    expect(rows[0].textContent).toContain("Programada");
    const url = new URL(calls[0].url, "http://x");
    expect(url.searchParams.get("leadId")).toBe(LEAD);
  });

  it("estado vacío y error de carga", async () => {
    stubCalendarFetch({ items: [] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    expect(await screen.findByText("Este lead no tiene citas.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500, headers: { "Content-Type": "application/json" } })));
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/No se pudieron cargar/);
  });

  it("agenda una cita ya vinculada al lead (lead bloqueado)", async () => {
    const calls = stubCalendarFetch({ items: [] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    await screen.findByText("Este lead no tiene citas.");
    fireEvent.click(screen.getByRole("button", { name: "Agendar cita" }));
    const form = await screen.findByTestId("event-form");
    const lead = within(form).getByLabelText("Lead") as HTMLSelectElement;
    expect(lead.value).toBe(LEAD);
    expect(lead.disabled).toBe(true);
    fireEvent.change(within(form).getByLabelText("Título"), { target: { value: "Primera llamada" } });
    fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ leadId: LEAD, title: "Primera llamada", type: "call" });
  });

  it("marca la cita como hecha con nota desde la ficha", async () => {
    const calls = stubCalendarFetch({ items: [calendarEvent(rec)], events: [rec] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    fireEvent.click((await screen.findAllByTestId("lead-event-row"))[0]);
    const detail = await screen.findByTestId("event-detail");
    fireEvent.click(within(detail).getByRole("button", { name: "Marcar como hecha" }));
    fireEvent.change(within(detail).getByLabelText(/Nota de resultado/), { target: { value: "Interesado" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Confirmar hecha" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ status: "done", outcomeNote: "Interesado" });
    await waitFor(() => expect(screen.getByTestId("event-status").textContent).toBe("Hecha"));
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith("/api/calendar")).length).toBeGreaterThan(1));
  });

  it("Viewer ve las citas pero no puede agendar ni cambiar estado", async () => {
    access.role = "Viewer";
    stubCalendarFetch({ items: [calendarEvent(rec)], events: [rec] });
    renderWithIntl(<LeadEventsSection leadId={LEAD} />);
    expect(screen.queryByRole("button", { name: "Agendar cita" })).toBeNull();
    fireEvent.click((await screen.findAllByTestId("lead-event-row"))[0]);
    const detail = await screen.findByTestId("event-detail");
    expect(within(detail).queryByRole("button", { name: "Marcar como hecha" })).toBeNull();
    expect(ME).toBeTruthy();
  });
});
