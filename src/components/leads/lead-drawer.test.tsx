import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Lead } from "@/lib/domain/lead";
import { LeadDrawer } from "@/components/leads/lead-drawer";
import { useUiStore } from "@/store/ui-store";
import { renderWithIntl } from "@/test/i18n-wrapper";

const UUID = "a3b503fe-1111-4222-8333-444455556666";

const access = vi.hoisted(() => ({
  ready: true,
  isAdmin: true,
  userId: "me-id" as string | null,
  canWrite: true as boolean,
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({
    role: access.isAdmin ? "Admin" : "Seller",
    ready: access.ready,
    canWriteLeads: access.canWrite,
    canUseCorreo: false,
    isAdmin: access.isAdmin,
    isVisitor: false,
    userId: access.userId,
  }),
}));
vi.mock("@/components/audit/lead-history-section", () => ({
  LeadHistorySection: () => null,
}));
vi.mock("@/components/leads/lead-emails-section", () => ({
  LeadEmailsSection: () => null,
}));
vi.mock("@/components/leads/ai-analysis-panel", () => ({
  AiAnalysisPanel: () => null,
}));

const lead = {
  id: "lead-1",
  url: "https://example.com/1",
  companyName: "Acme",
  status: "Nuevo",
  responsibleId: UUID,
  services: [],
  software: null,
  aiAnalysis: null,
  archived: false,
  favorite: false,
} as unknown as Lead;

let resolveTeam: (r: Response) => void;

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  access.ready = true;
  access.isAdmin = true;
  access.userId = "me-id";
  access.canWrite = true;
  useUiStore.setState({ leads: [lead], selectedLeadId: "lead-1" });
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (url === "/api/team") {
        return new Promise<Response>((r) => {
          resolveTeam = r;
        });
      }
      if (url === "/api/leads/lead-1") return Promise.resolve(json({ lead }));
      return Promise.resolve(json({}));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function optionTexts(): string[] {
  const select = screen.getByTestId("lead-responsible");
  return Array.from(select.querySelectorAll("option")).map(
    (o) => o.textContent ?? "",
  );
}

describe("LeadDrawer responsable (deep link)", () => {
  it("Admin: Cargando… mientras /api/team no responde, nunca el UUID", async () => {
    renderWithIntl(<LeadDrawer />);
    await waitFor(() => screen.getByTestId("lead-responsible"));
    expect(optionTexts()).toContain("Cargando…");
    expect(document.body.textContent).not.toContain(UUID);

    await act(async () => {
      resolveTeam(json({ members: [] }));
    });
    await waitFor(() => expect(optionTexts()).toContain("Usuario desconocido"));
    expect(document.body.textContent).not.toContain(UUID);
  });

  it("sesión aún sin resolver: placeholder neutro, nunca el UUID", async () => {
    access.ready = false;
    access.isAdmin = false;
    access.userId = null;
    renderWithIntl(<LeadDrawer />);
    await waitFor(() => screen.getByTestId("lead-responsible"));
    expect(optionTexts()).toContain("Cargando…");
    expect(document.body.textContent).not.toContain(UUID);
  });

  it("Seller: Otra persona, sin llamar a /api/team", async () => {
    access.isAdmin = false;
    renderWithIntl(<LeadDrawer />);
    await waitFor(() => screen.getByTestId("lead-responsible"));
    expect(optionTexts()).toContain("Otra persona");
    expect(document.body.textContent).not.toContain(UUID);
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith("/api/team");
  });
});

describe("LeadDrawer edición de lead", () => {
  it("muestra Editar y actualiza el lead mostrado al guardar", async () => {
    const updated = { ...lead, companyName: "Acme Nueva" } as Lead;
    vi.mocked(fetch).mockImplementation(((url: string, init?: RequestInit) => {
      if (url === "/api/team") return Promise.resolve(json({ members: [] }));
      if (url === "/api/leads/lead-1" && init?.method === "PATCH") {
        return Promise.resolve(json({ lead: updated }));
      }
      if (url === "/api/leads/lead-1") return Promise.resolve(json({ lead }));
      return Promise.resolve(json({}));
    }) as typeof fetch);
    renderWithIntl(<LeadDrawer />);
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const input = await screen.findByLabelText(/^Empresa/);
    fireEvent.change(input, { target: { value: "Acme Nueva" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(useUiStore.getState().leads[0].companyName).toBe("Acme Nueva"),
    );
    await waitFor(() =>
      expect(screen.queryByText("Editar lead")).toBeNull(),
    );
    expect(document.body.textContent).toContain("Acme Nueva");
  });

  it("oculta Editar sin permiso de escritura", async () => {
    access.canWrite = false;
    renderWithIntl(<LeadDrawer />);
    await waitFor(() => screen.getByTestId("lead-responsible"));
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
  });
});
