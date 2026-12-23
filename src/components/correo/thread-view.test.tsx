import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { ThreadView } from "./thread-view";
import type { EmailThread } from "./types";

vi.mock("sonner", () => {
  const toastFn = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  });
  return { toast: toastFn };
});

const thread: EmailThread = {
  id: "ed07cdd4-c542-4f9a-8b8e-bd73e358c6cd",
  subject: "Presupuesto",
  from_address: "ana@example.com",
  from_name: "Ana",
  mailbox_address: "hola@galladev.com",
  last_message_at: "2026-10-02T12:00:00.000Z",
  is_read: true,
  message_count: 1,
  lead_id: null,
  created_at: "2026-10-02T12:00:00.000Z",
};

describe("ThreadView con 500 vacío", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 })),
    );
  });

  it("muestra el error en español y no Unexpected end of JSON input", async () => {
    renderWithIntl(
      <ThreadView
        thread={thread}
        onMarkRead={() => {}}
        onLinkLead={() => {}}
      />,
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });

    const message = String(vi.mocked(toast.error).mock.calls[0]?.[0]);
    expect(message).toBe(
      "El servidor respondió sin datos (HTTP 500). Inténtalo de nuevo o revisa los registros.",
    );
    expect(message).not.toContain("Unexpected end of JSON input");
  });
});

describe("ThreadView adjuntos (proxy en una sola pestaña)", () => {
  const msg = {
    id: "m1",
    resend_email_id: "r1",
    message_id: null,
    direction: "inbound",
    from_address: "ana@example.com",
    from_name: "Ana",
    to_addresses: ["hola@galladev.com"],
    cc_addresses: [],
    subject: "Presupuesto",
    body_html: null,
    body_text: "Hola",
    send_status: "received",
    received_at: "2026-10-02T12:00:00.000Z",
    created_at: "2026-10-02T12:00:00.000Z",
  };
  const pdf = {
    id: "11111111-1111-4111-8111-111111111111",
    message_id: "m1",
    filename: "factura.pdf",
    content_type: "application/pdf",
    size_bytes: 2048,
  };
  const zip = {
    id: "22222222-2222-4222-8222-222222222222",
    message_id: "m1",
    filename: "fotos.zip",
    content_type: "application/zip",
    size_bytes: 4096,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ok: true, messages: [msg], attachments: [pdf, zip] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
  });

  it("enlaza al proxy de mismo origen sin window.open ni location.assign", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { findByText } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );

    const pdfLink = (await findByText("factura.pdf")).closest("a")!;
    expect(pdfLink.getAttribute("href")).toBe(`/api/email/attachments/${pdf.id}/file`);
    expect(pdfLink.getAttribute("target")).toBe("_blank");
    expect(pdfLink.getAttribute("rel")).toContain("noopener");
    expect(pdfLink.hasAttribute("download")).toBe(false);

    // Un archivo comprimido avisa antes de ofrecer la descarga.
    fireEvent.click((await findByText("fotos.zip")).closest("button")!);
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/archivos comprimidos/i);
    const zipLink = screen.getByRole("link", { name: "Descargar de todos modos" });
    expect(zipLink.getAttribute("href")).toBe(`/api/email/attachments/${zip.id}/file`);
    expect(zipLink.getAttribute("download")).toBe("fotos.zip");
    expect(zipLink.hasAttribute("target")).toBe(false);

    pdfLink.addEventListener("click", (e) => e.preventDefault());
    pdfLink.click();
    expect(open).not.toHaveBeenCalled();
    // Solo la carga del hilo: el clic no pide URLs firmadas.
    expect(vi.mocked(fetch).mock.calls.every(([u]) => !String(u).includes("/attachments/"))).toBe(true);
    open.mockRestore();
  });
});

describe("ThreadView Cc y Cco", () => {
  const base = {
    resend_email_id: "r1",
    message_id: null,
    from_name: "GallaDev",
    to_addresses: ["ana@example.com"],
    cc_addresses: ["copia@example.com"],
    subject: "Presupuesto",
    body_html: null,
    body_text: "Hola",
    send_status: "delivered",
    received_at: "2026-10-02T12:00:00.000Z",
    created_at: "2026-10-02T12:00:00.000Z",
  };

  function stubMessages(messages: unknown[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: true, messages, attachments: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
  }

  it("muestra CCO solo en mensajes enviados por nosotros", async () => {
    stubMessages([
      {
        ...base,
        id: "out",
        direction: "outbound",
        from_address: "hola@galladev.com",
        bcc_addresses: ["jefe@example.com"],
      },
      {
        ...base,
        id: "in",
        direction: "inbound",
        from_address: "ana@example.com",
        bcc_addresses: ["hola@galladev.com"],
      },
    ]);
    const { findByText, queryAllByText } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    expect(await findByText("CCO: jefe@example.com")).toBeInTheDocument();
    expect(queryAllByText(/^CCO:/)).toHaveLength(1);
    expect(queryAllByText("CC: copia@example.com")).toHaveLength(2);
  });
});

describe("ThreadView: origen de la vinculación con el lead", () => {
  const linked: EmailThread = { ...thread, lead_id: "lead-1" };

  function stubThread(serverThread: Record<string, unknown>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              thread: serverThread,
              messages: [],
              attachments: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
  }

  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("indica que la vinculación fue automática", async () => {
    stubThread({ lead_id: "lead-1", lead_link_source: "auto" });
    const { findByTestId } = renderWithIntl(
      <ThreadView thread={linked} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    await waitFor(async () => {
      expect(await findByTestId("linked-lead-badge")).toHaveTextContent(
        "Lead vinculado · automático",
      );
    });
    expect(await findByTestId("linked-lead-badge")).toHaveAttribute("title");
  });

  it("indica que la vinculación fue manual", async () => {
    stubThread({ lead_id: "lead-1", lead_link_source: "manual" });
    const { findByTestId } = renderWithIntl(
      <ThreadView thread={linked} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    await waitFor(async () => {
      expect(await findByTestId("linked-lead-badge")).toHaveTextContent(
        "Lead vinculado · manual",
      );
    });
    expect(await findByTestId("linked-lead-badge")).not.toHaveAttribute("title");
  });

  it("un hilo anterior sin origen registrado se muestra como manual", async () => {
    stubThread({ lead_id: "lead-1", lead_link_source: null });
    const { findByTestId } = renderWithIntl(
      <ThreadView thread={linked} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    expect(await findByTestId("linked-lead-badge")).toHaveTextContent("manual");
  });

  it("sin lead no muestra la etiqueta de vinculación", async () => {
    stubThread({ lead_id: null, lead_link_source: null });
    const { queryByTestId, findByText } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    await findByText("Vincular lead");
    expect(queryByTestId("linked-lead-badge")).toBeNull();
  });
});

describe("ThreadView en pantallas estrechas (sin desplazamiento horizontal)", () => {
  const long = "https://ejemplo.com/" + "a".repeat(300);
  const msg = {
    id: "m1",
    resend_email_id: "r1",
    message_id: null,
    direction: "inbound",
    from_address: "una.direccion.muy.larga.de.remitente@dominio-extremadamente-largo.example.com",
    from_name: null,
    to_addresses: ["hola@galladev.com"],
    cc_addresses: [],
    subject: "Presupuesto",
    body_html: null,
    body_text: long,
    send_status: "received",
    received_at: "2026-10-02T12:00:00.000Z",
    created_at: "2026-10-02T12:00:00.000Z",
  };

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: true, messages: [msg], attachments: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
  });

  it("la conversación se ajusta al ancho: contenedores con min-w-0 y texto que parte URLs largas", async () => {
    const { container, findByText } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    const body = await findByText(long);
    expect(body.tagName).toBe("PRE");
    expect(body.className).toContain("whitespace-pre-wrap");
    expect(body.className).toContain("[overflow-wrap:anywhere]");

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("min-w-0");
    expect(root.className).toContain("overflow-hidden");

    const scroller = container.querySelector(".overflow-y-auto") as HTMLElement;
    expect(scroller.className).toContain("min-h-0");
    expect(scroller.className).toContain("min-w-0");
    expect(scroller.className).toContain("flex-1");
    expect(scroller.className).toContain("overflow-x-hidden");

    const card = body.closest("div.rounded-lg") as HTMLElement;
    expect(card.className).toContain("max-w-full");
    expect(card.className).toContain("overflow-hidden");
  });

  it("el iframe del HTML ocupa como mucho el ancho de la tarjeta", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              messages: [{ ...msg, body_html: "<table><tr><td>x</td></tr></table>", body_text: null }],
              attachments: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    const { findByTitle } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    const frame = await findByTitle("Contenido del correo");
    expect(frame.className).toContain("w-full");
    expect(frame.className).toContain("max-w-full");
    expect(frame.getAttribute("srcdoc")).toContain("max-width:100%");
  });
});

describe("ThreadView: Spam y adjuntos peligrosos", () => {
  const baseMsg = {
    id: "m1",
    resend_email_id: "r1",
    message_id: null,
    direction: "inbound",
    from_address: "ana@example.com",
    from_name: "Ana",
    to_addresses: ["hola@galladev.com"],
    cc_addresses: [],
    subject: "Hola",
    body_html: '<p><a href="https://seur.com/ok">Ver</a></p>',
    body_text: null,
    send_status: "received",
    received_at: "2026-10-02T12:00:00.000Z",
    created_at: "2026-10-02T12:00:00.000Z",
  };
  const att = (id: string, filename: string, content_type: string) => ({
    id,
    message_id: "m1",
    filename,
    content_type,
    size_bytes: 10,
  });

  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              messages: [baseMsg],
              attachments: [
                att("a1", "factura.pdf.exe", "application/octet-stream"),
                att("a2", "ok.pdf", "application/pdf"),
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
  });

  it("un adjunto peligroso no tiene enlace de descarga y se marca como bloqueado", async () => {
    const { findByTestId, queryByRole } = renderWithIntl(
      <ThreadView thread={thread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    const blocked = await findByTestId("attachment-blocked");
    expect(blocked).toHaveTextContent("factura.pdf.exe");
    expect(blocked).toHaveTextContent("Bloqueado");
    expect(blocked.closest("a")).toBeNull();
    expect(queryByRole("link", { name: /factura\.pdf\.exe/ })).toBeNull();
  });

  it("en Spam, enlaces y adjuntos están desactivados hasta revelarlos", async () => {
    const spamThread = { ...thread, spam_at: "2026-10-02T12:00:00.000Z" };
    const { findByTestId } = renderWithIntl(
      <ThreadView thread={spamThread} onMarkRead={() => {}} onLinkLead={() => {}} />,
    );
    await findByTestId("spam-banner");
    expect(await screen.findByTestId("attachment-locked")).toHaveTextContent("ok.pdf");
    expect(screen.queryByRole("link", { name: /ok\.pdf/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Abrir enlace a seur.com" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Mostrar enlaces y adjuntos" }));
    expect(screen.queryByTestId("attachment-locked")).toBeNull();
    expect(screen.getByRole("link", { name: /ok\.pdf/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir enlace a seur.com" })).toBeEnabled();
    // Un adjunto peligroso sigue bloqueado aunque se revele.
    expect(screen.getByTestId("attachment-blocked")).toBeInTheDocument();
  });

  it("«Bloquear remitente» deja elegir dirección o dominio y manda el spam", async () => {
    const onStateChange = vi.fn();
    const calls: [string, RequestInit | undefined][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init]);
        const json = url.includes("blocked-senders")
          ? { ok: true, blocked: { id: "1" } }
          : { ok: true, messages: [baseMsg], attachments: [] };
        return new Response(JSON.stringify(json), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    renderWithIntl(
      <ThreadView
        thread={thread}
        onMarkRead={() => {}}
        onLinkLead={() => {}}
        onStateChange={onStateChange}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Bloquear remitente" }));
    fireEvent.click(screen.getByLabelText("Todo el dominio (example.com)"));
    fireEvent.click(screen.getByRole("button", { name: "Bloquear" }));
    await waitFor(() => expect(onStateChange).toHaveBeenCalledWith({ spam: true }));
    const post = calls.find(([u]) => u.includes("blocked-senders"))!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ kind: "domain", value: "example.com" });
  });
});
