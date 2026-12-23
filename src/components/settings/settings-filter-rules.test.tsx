import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";

vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => ({ canUseCorreo: true, ready: true }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SettingsFilterRules } from "./settings-filter-rules";

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("SettingsFilterRules", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lista, crea, edita y borra reglas", async () => {
    const rule = { id: "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd", field: "subject", value: "promo", action: "spam", created_at: "x" };
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (!init?.method) return json({ ok: true, rules: [rule] });
      if (init.method === "POST") return json({ ok: true, rule: { ...JSON.parse(String(init.body)), id: "n1", created_at: "y" } });
      if (init.method === "PATCH") return json({ ok: true, rule: { ...JSON.parse(String(init.body)), id: rule.id, created_at: "x" } });
      return json({ ok: true });
    });
    renderWithIntl(<SettingsFilterRules />);
    expect(await screen.findByText("Si el asunto contiene «promo» → Spam")).toBeInTheDocument();

    const add = screen.getByRole("button", { name: "Añadir regla" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("contiene"), { target: { value: "Factura Falsa" } });
    fireEvent.change(screen.getByLabelText("Mover a"), { target: { value: "trash" } });
    fireEvent.click(add);
    expect(await screen.findByText(/«Factura Falsa»/)).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === "POST");
    expect(JSON.parse(post![1].body)).toEqual({ field: "sender", value: "Factura Falsa", action: "trash" });

    fireEvent.click(screen.getByRole("button", { name: "Editar la regla «promo»" }));
    fireEvent.change(screen.getByLabelText("contiene"), { target: { value: "oferta" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText("Si el asunto contiene «oferta» → Spam")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u, i]) => i?.method === "PATCH" && String(u).includes(rule.id))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Borrar la regla «oferta»" }));
    await waitFor(() => expect(screen.queryByText(/«oferta»/)).toBeNull());
  });

  it("estado vacío", async () => {
    fetchMock.mockReturnValue(json({ ok: true, rules: [] }));
    renderWithIntl(<SettingsFilterRules />);
    expect(await screen.findByText("No hay reglas.")).toBeInTheDocument();
  });
});
