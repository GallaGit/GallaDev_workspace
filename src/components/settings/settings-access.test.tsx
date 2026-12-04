import type { ReactNode } from "react";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsIntegrations } from "./settings-integrations";
import { renderWithIntl } from "@/test/i18n-wrapper";

const access = vi.hoisted(() => ({
  isAdmin: false,
  ready: true,
}));

vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({
    role: access.isAdmin ? "Admin" : "Seller",
    ready: access.ready,
    canWriteLeads: true,
    isAdmin: access.isAdmin,
    userId: "u1",
    isVisitor: false,
    pending: false,
  }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
}));

function renderWithQuery(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  access.isAdmin = false;
  access.ready = true;
});

describe("lecturas de ajustes", () => {
  it("un Seller no pide /api/settings", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderWithQuery(
      <SettingsIntegrations />,
    );
    expect(
      await screen.findByText(
        "Solo un administrador puede ver la configuración de integraciones.",
      ),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

function publicSettings(secretsManagedByEnv: boolean) {
  const masked = { configured: true, preview: "••••1234", source: "env" };
  const connection = { status: "never", lastSyncedAt: null, lastError: null };
  return {
    authDisabled: false,
    secretsManagedByEnv,
    ai: {
      configured: true,
      provider: "groq",
      apiKey: masked,
      model: "fake-model",
      connection,
    },
    serpapi: { configured: true, apiKey: masked, connection },
  };
}

describe("API keys gestionadas por entorno", () => {
  async function renderAdmin(managed: boolean) {
    access.isAdmin = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => publicSettings(managed),
      })),
    );
    renderWithQuery(<SettingsIntegrations />);
    await screen.findByLabelText("Proveedor");
  }

  it("muestra el campo enmascarado, solo lectura y con el texto i18n", async () => {
    await renderAdmin(true);
    const field = document.getElementById("ai-key") as HTMLInputElement;
    expect(field.readOnly).toBe(true);
    expect(field.disabled).toBe(true);
    expect(field.value).not.toContain("fake");
    expect(
      screen.getByText(
        "Se gestiona con variables de entorno en el servidor (GROQ_API_KEY)",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Se gestiona con variables de entorno en el servidor (SERPAPI_API_KEY)",
      ),
    ).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("en desarrollo el campo sigue editable", async () => {
    await renderAdmin(false);
    const field = document.getElementById("ai-key") as HTMLInputElement;
    expect(field.readOnly).toBe(false);
    expect(field.disabled).toBe(false);
    await waitFor(() =>
      expect(screen.queryByText(/Se gestiona con variables/)).toBeNull(),
    );
    vi.unstubAllGlobals();
  });
});
