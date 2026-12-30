import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsMeetingRoom } from "./settings-meeting-room";
import { renderWithIntl } from "@/test/i18n-wrapper";

const access = vi.hoisted(() => ({ role: "Seller" as "Admin" | "Seller" | "Viewer" }));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ role: access.role, ready: true }),
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let calls: Array<{ method: string; body: unknown }>;
beforeEach(() => {
  access.role = "Seller";
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, body });
      if (method === "PUT") return json({ ok: true, url: body.url });
      return json({ url: "https://whereby.com/sala" });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SettingsMeetingRoom", () => {
  it("carga, edita y guarda el enlace propio", async () => {
    renderWithIntl(<SettingsMeetingRoom />);
    const input = (await screen.findByLabelText("Enlace de tu sala (https)")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("https://whereby.com/sala"));
    fireEvent.change(input, { target: { value: "https://meet.example.com/yo" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar sala" }));
    await screen.findByText("Sala guardada");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ url: "https://meet.example.com/yo" });
  });

  it("rechaza http sin llamar al servidor y permite vaciar", async () => {
    renderWithIntl(<SettingsMeetingRoom />);
    const input = (await screen.findByLabelText("Enlace de tu sala (https)")) as HTMLInputElement;
    await waitFor(() => expect(input.value).not.toBe(""));
    fireEvent.change(input, { target: { value: "http://x.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar sala" }));
    expect((await screen.findByRole("alert")).textContent).toContain("https");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar sala" }));
    await screen.findByText("Sala eliminada");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ url: null });
  });

  it("Viewer no ve el panel", () => {
    access.role = "Viewer";
    renderWithIntl(<SettingsMeetingRoom />);
    expect(screen.queryByLabelText("Enlace de tu sala (https)")).toBeNull();
  });
});
