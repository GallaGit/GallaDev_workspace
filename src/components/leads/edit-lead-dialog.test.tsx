import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Lead } from "@/lib/domain/lead";
import { EditLeadDialog } from "@/components/leads/edit-lead-dialog";
import { renderWithIntl } from "@/test/i18n-wrapper";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const lead = {
  id: "lead-1",
  companyName: "Acme",
  website: "https://acme.es",
  email: "info@acme.es",
  phone: null,
  city: null,
  employees: 5,
  services: ["Fiscal"],
  nextFollowUp: "2026-01-10T00:00:00.000Z",
  status: "Nuevo",
} as unknown as Lead;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setup(fetchImpl: () => Promise<Response>) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  renderWithIntl(
    <EditLeadDialog
      lead={lead}
      open
      onOpenChange={onOpenChange}
      onSaved={onSaved}
    />,
  );
  return { fetchMock, onSaved, onOpenChange };
}

const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EditLeadDialog", () => {
  it("inicializa desde el lead", () => {
    setup(() => Promise.resolve(json({})));
    expect((screen.getByLabelText("Ciudad") as HTMLInputElement).value).toBe("");
    expect(
      (screen.getByLabelText("Próximo seguimiento") as HTMLInputElement).value,
    ).toBe("2026-01-10");
    expect((screen.getByLabelText("Empleados") as HTMLInputElement).value).toBe(
      "5",
    );
  });

  it("sin cambios cierra sin llamar a la API", () => {
    const { fetchMock, onOpenChange } = setup(() =>
      Promise.resolve(json({})),
    );
    submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("envía solo los campos modificados y llama a onSaved", async () => {
    const updated = { ...lead, city: "Madrid", phone: null, employees: null };
    const { fetchMock, onSaved } = setup(() =>
      Promise.resolve(json({ lead: updated })),
    );
    fireEvent.change(screen.getByLabelText("Ciudad"), {
      target: { value: "  Madrid " },
    });
    fireEvent.change(screen.getByLabelText("Empleados"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("Próximo seguimiento"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fiscal" }));
    submit();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/leads/lead-1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({
      city: "Madrid",
      employees: null,
      nextFollowUp: null,
      services: [],
    });
  });

  it("rechaza empresa vacía en cliente", async () => {
    const { fetchMock } = setup(() => Promise.resolve(json({})));
    fireEvent.change(screen.getByLabelText(/^Empresa/), {
      target: { value: "   " },
    });
    submit();
    expect(await screen.findByText("La empresa es obligatoria")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("valida el diff en cliente (correo no válido)", async () => {
    const { fetchMock } = setup(() => Promise.resolve(json({})));
    fireEvent.change(screen.getByLabelText("Correo general"), {
      target: { value: "no-es-correo" },
    });
    submit();
    expect(await screen.findByText("Correo no válido")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("muestra fieldErrors devueltos por el servidor", async () => {
    const { onSaved } = setup(() =>
      Promise.resolve(
        json(
          { error: "Datos del lead no válidos", fieldErrors: { phone: "Teléfono rechazado" } },
          400,
        ),
      ),
    );
    fireEvent.change(screen.getByLabelText("Teléfono"), {
      target: { value: "+34 600 000 000" },
    });
    submit();
    expect(await screen.findByText("Teléfono rechazado")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
