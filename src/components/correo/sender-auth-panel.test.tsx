import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { SenderAuthRow, SuspiciousBanner } from "./sender-auth-panel";
import type { EmailMessage } from "./types";

function msg(over: Partial<EmailMessage> = {}): EmailMessage {
  return {
    id: "m1",
    resend_email_id: "r1",
    message_id: null,
    direction: "inbound",
    from_address: "ana@x.com",
    from_name: null,
    to_addresses: ["hola@galladev.com"],
    cc_addresses: [],
    subject: "Hola",
    body_html: null,
    body_text: "hola",
    send_status: "delivered",
    received_at: "2026-12-01T10:00:00Z",
    created_at: "2026-12-01T10:00:00Z",
    ...over,
  };
}

describe("autenticación del remitente en el hilo", () => {
  afterEach(() => cleanup());

  it("sin datos: muestra «sin datos» y no marca sospechoso", () => {
    renderWithIntl(<SenderAuthRow message={msg()} />);
    expect(screen.getByText("SPF: sin datos")).toBeInTheDocument();
    expect(screen.getByText("DKIM: sin datos")).toBeInTheDocument();
    expect(screen.getByText("DMARC: sin datos")).toBeInTheDocument();
    expect(screen.queryByTestId("suspicious-badge")).toBeNull();
  });

  it("todo correcto: sin insignia", () => {
    renderWithIntl(
      <SenderAuthRow message={msg({ auth_results: { spf: "pass", dkim: "pass", dmarc: "pass" } })} />,
    );
    expect(screen.getByText("SPF: correcto")).toBeInTheDocument();
    expect(screen.queryByTestId("suspicious-badge")).toBeNull();
  });

  it("un fallo muestra la insignia «Sospechoso»", () => {
    renderWithIntl(
      <SenderAuthRow message={msg({ auth_results: { spf: "fail", dkim: "pass", dmarc: "pass" } })} />,
    );
    expect(screen.getByText("SPF: fallo")).toBeInTheDocument();
    expect(screen.getByTestId("suspicious-badge")).toBeInTheDocument();
  });

  it("banner: lista los motivos (fallo y Reply-To de otro dominio)", () => {
    renderWithIntl(
      <SuspiciousBanner
        messages={[
          msg({
            auth_results: { spf: "pass", dkim: "pass", dmarc: "fail" },
            reply_to_addresses: ["otro@evil.com"],
          }),
        ]}
      />,
    );
    const banner = screen.getByTestId("suspicious-banner");
    expect(banner).toHaveTextContent("Correo sospechoso");
    expect(banner).toHaveTextContent("DMARC falló");
    expect(banner).toHaveTextContent("evil.com");
  });

  it("banner: nada si no hay sospecha o si el mensaje es saliente", () => {
    const { container } = renderWithIntl(
      <SuspiciousBanner
        messages={[
          msg({ direction: "outbound", auth_results: { spf: "fail", dkim: "fail", dmarc: "fail" } }),
          msg({ id: "m2" }),
        ]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
