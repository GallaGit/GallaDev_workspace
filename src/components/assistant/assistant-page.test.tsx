import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { AssistantPage } from "./assistant-page";

vi.mock("@/components/layout/topbar", () => ({
  Topbar: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

beforeEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("AssistantPage", () => {
  it("muestra el aviso de alcance y ejemplos accesibles por teclado", () => {
    renderWithIntl(<AssistantPage />);
    expect(screen.getByText("Solo puedo leer datos de GDW; no hago cambios.")).toBeTruthy();
    const examples = screen.getAllByRole("button", { name: /seguimiento|Lead Score|pipeline|Valencia/ });
    expect(examples.length).toBe(4);
    expect(screen.getByLabelText("Pregunta para el asistente")).toBeTruthy();
  });

  it("envía una pregunta, pinta la respuesta y chips de fuentes hacia el lead", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ reply: "Acme está vencido.", sources: [{ type: "lead", id: "abc-1", label: "Acme SL" }] }),
    );
    renderWithIntl(<AssistantPage />);
    fireEvent.change(screen.getByLabelText("Pregunta para el asistente"), { target: { value: "¿vencidos?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pregunta" }));
    expect(await screen.findByText("Acme está vencido.")).toBeTruthy();
    const chip = screen.getByRole("link", { name: "Acme SL" });
    expect(chip.getAttribute("href")).toBe("/leads?lead=abc-1");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.messages).toEqual([{ role: "user", content: "¿vencidos?" }]);
  });

  it("Enviar es solo icono con aria-label y title; Nueva conversación es compacto y reinicia", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ reply: "hecho", sources: [] }));
    renderWithIntl(<AssistantPage />);
    const send = screen.getByRole("button", { name: "Enviar pregunta" });
    expect(send.textContent).toBe("");
    expect(send.getAttribute("title")).toBe("Enviar pregunta");
    expect(screen.queryByRole("button", { name: "Nueva conversación" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Pregunta para el asistente"), { target: { value: "hola" } });
    fireEvent.click(send);
    await screen.findByText("hecho");
    const fresh = screen.getByRole("button", { name: "Nueva conversación" });
    expect(fresh.textContent).toBe("");
    expect(fresh.getAttribute("title")).toBe("Nueva conversación");
    expect(fresh.className).toContain("w-8");
    fireEvent.click(fresh);
    expect(screen.queryByText("hecho")).toBeNull();
    expect(screen.getAllByRole("button", { name: /seguimiento|Lead Score|pipeline|Valencia/ }).length).toBe(4);
  });

  it("un ejemplo se envía al pulsarlo", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ reply: "ok", sources: [] }));
    renderWithIntl(<AssistantPage />);
    fireEvent.click(screen.getByRole("button", { name: /seguimiento vencido/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("ok")).toBeTruthy();
  });

  it("429 muestra el estado de límite con los segundos de Retry-After", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false }, 429, { "Retry-After": "42" }));
    renderWithIntl(<AssistantPage />);
    fireEvent.change(screen.getByLabelText("Pregunta para el asistente"), { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pregunta" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("42 s");
  });

  it("error genérico y de red muestran alerta con reintento", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false }, 502));
    renderWithIntl(<AssistantPage />);
    fireEvent.change(screen.getByLabelText("Pregunta para el asistente"), { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pregunta" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No pude obtener respuesta");

    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("No hay conexión"));
  });
});
