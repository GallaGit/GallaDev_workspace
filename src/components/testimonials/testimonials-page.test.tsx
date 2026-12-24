import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { demoTestimonials } from "@/lib/testimonials/demo";
import { TestimonialsPage } from "./testimonials-page";

vi.mock("@/components/layout/topbar", () => ({ Topbar: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const fetchMock = vi.fn();
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("TestimonialsPage", () => {
  it("muestra pendientes con contador, aviso demo y aplica acciones en local", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ ok: true, demo: true })
        : Response.json({ ok: true, demo: true, testimonials: demoTestimonials("all") }),
    );
    renderWithIntl(<TestimonialsPage />);
    await waitFor(() => expect(screen.getAllByTestId("testimonial-card")).toHaveLength(2));
    expect(screen.getByTestId("testimonials-pending-count")).toHaveTextContent("2");
    expect(screen.getByTestId("testimonials-demo-notice")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Aprobar" })[0]);
    await waitFor(() => expect(screen.getAllByTestId("testimonial-card")).toHaveLength(1));
    expect(screen.getByTestId("testimonials-pending-count")).toHaveTextContent("1");
  });

  it("borrar pide confirmación", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(
      Response.json({ ok: true, demo: true, testimonials: demoTestimonials("all") }),
    );
    renderWithIntl(<TestimonialsPage />);
    await waitFor(() => screen.getAllByTestId("testimonial-card"));
    fireEvent.click(screen.getAllByRole("button", { name: "Borrar" })[0]);
    expect(await screen.findByText("¿Borrar esta reseña?")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("explica la variable que falta sin romper", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(
      Response.json(
        { ok: false, code: "not_configured", missing: "TESTIMONIALS_ADMIN_SECRET" },
        { status: 503 },
      ),
    );
    renderWithIntl(<TestimonialsPage />);
    const alert = await screen.findByTestId("testimonials-error");
    expect(alert).toHaveTextContent("TESTIMONIALS_ADMIN_SECRET");
  });
});
