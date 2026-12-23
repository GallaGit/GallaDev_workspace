import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";

vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ canUseCorreo: true, ready: true }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SettingsBlockedSenders } from "./settings-blocked-senders";

const json = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));

describe("SettingsBlockedSenders", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("distingue lo aprendido de los bloqueos manuales y permite quitar ambos", async () => {
    fetchMock.mockImplementation((_u: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? json({ ok: true })
        : json({
            ok: true,
            blocked: [
              { id: "1", kind: "address", value: "manual@spam.com", source: "manual", created_at: "x" },
              { id: "2", kind: "address", value: "aprendido@spam.com", source: "learned", created_at: "x" },
              { id: "3", kind: "domain", value: "viejo.com", created_at: "x" },
            ],
          }),
    );
    renderWithIntl(<SettingsBlockedSenders />);
    expect(await screen.findByText("aprendido@spam.com")).toBeInTheDocument();
    expect(screen.getAllByTestId("learned-badge")).toHaveLength(1);
    expect(screen.getByTestId("learned-badge")).toHaveTextContent("Aprendido");

    fireEvent.click(screen.getByRole("button", { name: "Desbloquear aprendido@spam.com" }));
    await waitFor(() => expect(screen.queryByText("aprendido@spam.com")).toBeNull());
    expect(screen.getByText("manual@spam.com")).toBeInTheDocument();
    expect(screen.getByText("viejo.com")).toBeInTheDocument();
  });
});
