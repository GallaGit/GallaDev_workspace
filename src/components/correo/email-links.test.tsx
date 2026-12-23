import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { EmailLinks } from "./email-links";

const HTML =
  '<p><a href="https://seur.com/ok">Seguimiento</a>' +
  '<a href="https://seur-paquete.xyz/x">Reprogramar</a></p>';

describe("EmailLinks", () => {
  let open: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => null);
  });
  afterEach(() => {
    cleanup();
    open.mockRestore();
  });

  it("muestra el dominio real de cada enlace", () => {
    renderWithIntl(<EmailLinks html={HTML} senderAddress="avisos@seur.com" />);
    expect(screen.getByText("Destino: seur.com")).toBeInTheDocument();
    expect(screen.getByText("Destino: seur-paquete.xyz")).toBeInTheDocument();
  });

  it("enlace con el dominio del remitente: se abre sin confirmar, sin referrer", () => {
    renderWithIntl(<EmailLinks html={HTML} senderAddress="avisos@seur.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir enlace a seur.com" }));
    expect(open).toHaveBeenCalledWith("https://seur.com/ok", "_blank", "noopener,noreferrer");
  });

  it("dominio que no coincide: avisa y solo abre tras confirmar", () => {
    renderWithIntl(<EmailLinks html={HTML} senderAddress="avisos@seur.com" />);
    expect(screen.getByText("El dominio no coincide con el del remitente.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir enlace a seur-paquete.xyz" }));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Abrir enlace a seur-paquete.xyz" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir de todos modos" }));
    expect(open).toHaveBeenCalledWith("https://seur-paquete.xyz/x", "_blank", "noopener,noreferrer");
  });

  it("texto visible con otra URL: aviso", () => {
    renderWithIntl(
      <EmailLinks
        html='<a href="https://evil.test/x">https://seur.com/seguimiento</a>'
        senderAddress="a@evil.test"
      />,
    );
    expect(screen.getByText("El texto del enlace muestra otro dominio.")).toBeInTheDocument();
  });

  it("en Spam los enlaces están desactivados", () => {
    renderWithIntl(<EmailLinks html={HTML} senderAddress="avisos@seur.com" disabled />);
    const button = screen.getByRole("button", { name: "Abrir enlace a seur.com" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(open).not.toHaveBeenCalled();
  });
});
