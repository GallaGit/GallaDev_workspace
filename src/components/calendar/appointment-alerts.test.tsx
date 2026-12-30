import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { useUiStore } from "@/store/ui-store";
import type { Lead } from "@/lib/domain/lead";
import {
  ALERT_GRACE_MS,
  AppointmentAlerts,
  DISMISSED_KEY,
  activeAlerts,
  formatCountdown,
} from "./appointment-alerts";
import { LEAD, calendarEvent, eventRecord, stubCalendarFetch } from "./calendar-test-utils";

const access = vi.hoisted(() => ({ role: "Admin" as string, ready: true, isVisitor: false }));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ role: access.role, userId: "u", ready: access.ready, isVisitor: access.isVisitor }),
}));

const NOW = new Date("2026-12-29T10:00:00.000Z");
const min = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString();
const ev = (id: string, startMin: number, over = {}) =>
  calendarEvent(
    eventRecord({
      id,
      status: "scheduled",
      leadId: LEAD,
      startsAt: min(startMin),
      endsAt: min(startMin + 30),
      meetingUrl: "https://whereby.com/sala",
      ...over,
    }),
  );

function memoryStorage() {
  const m = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    writable: true,
    value: {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      clear: () => m.clear(),
    },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  memoryStorage();
  access.role = "Admin";
  access.ready = true;
  access.isVisitor = false;
  useUiStore.setState({ leads: [{ id: LEAD, companyName: "Acme", archived: false } as Lead] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe("activeAlerts", () => {
  const now = NOW.getTime();
  it("solo citas propias programadas dentro de 10 min (o recién empezadas) y no descartadas", () => {
    const items = [
      ev("a", 9),
      ev("b", 11),
      ev("c", -4),
      ev("d", -6),
      ev("e", 5, { status: "pending" }),
      { ...ev("f", 5), mine: false },
      ev("g", 3),
    ];
    expect(activeAlerts(items, now, { g: now }).map((e) => e.id)).toEqual(["c", "a"]);
    expect(ALERT_GRACE_MS).toBe(300_000);
  });
  it("formatCountdown", () => {
    expect(formatCountdown(61_000)).toBe("01:01");
    expect(formatCountdown(-5)).toBe("00:00");
  });
});

describe("AppointmentAlerts", () => {
  it("muestra modal con hora, nombre y botón de videollamada", async () => {
    stubCalendarFetch({ items: [ev("a", 9)] });
    renderWithIntl(<AppointmentAlerts />);
    await flush();
    expect(screen.getByTestId("appointment-alert-modal")).toBeTruthy();
    expect(screen.getByTestId("appointment-alert-name").textContent).toBe("Acme");
    expect(screen.getByTestId("appointment-alert-time").textContent).toBe("11:09");
    const link = screen.getByRole("link", { name: /videollamada/i });
    expect(link.getAttribute("href")).toBe("https://whereby.com/sala");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("no hace nada si no hay citas próximas, para Viewer ni para visitantes", async () => {
    const calls = stubCalendarFetch({ items: [ev("a", 30)] });
    renderWithIntl(<AppointmentAlerts />);
    await flush();
    expect(screen.queryByTestId("appointment-alert-modal")).toBeNull();
    cleanup();
    for (const patch of [{ role: "Viewer" }, { isVisitor: true }]) {
      Object.assign(access, patch);
      calls.length = 0;
      renderWithIntl(<AppointmentAlerts />);
      await flush();
      expect(calls).toHaveLength(0);
      cleanup();
    }
  });

  it("minimizar colapsa a widget con cuenta atrás; la x descarta y no vuelve", async () => {
    stubCalendarFetch({ items: [ev("a", 9)] });
    const { unmount } = renderWithIntl(<AppointmentAlerts />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: /minimizar/i }));
    expect(screen.queryByTestId("appointment-alert-modal")).toBeNull();
    expect(screen.getByTestId("appointment-alert-countdown").textContent).toBe("09:00");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByTestId("appointment-alert-countdown").textContent).toBe("08:57");

    fireEvent.click(screen.getByRole("button", { name: /descartar/i }));
    expect(screen.queryByTestId("appointment-alert-widgets")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(DISMISSED_KEY)!)).toHaveProperty("a");
    unmount();

    stubCalendarFetch({ items: [ev("a", 9)] });
    renderWithIntl(<AppointmentAlerts />);
    await flush();
    expect(screen.queryByTestId("appointment-alert-modal")).toBeNull();
    expect(screen.queryByTestId("appointment-alert-widgets")).toBeNull();
  });

  it("varias citas: una modal cada vez, el resto en widgets", async () => {
    stubCalendarFetch({ items: [ev("a", 4), ev("b", 8)] });
    renderWithIntl(<AppointmentAlerts />);
    await flush();
    expect(screen.getAllByTestId("appointment-alert-modal")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /minimizar/i }));
    expect(screen.getAllByTestId("appointment-alert-widget")).toHaveLength(1);
    expect(screen.getAllByTestId("appointment-alert-modal")).toHaveLength(1);
  });
});
