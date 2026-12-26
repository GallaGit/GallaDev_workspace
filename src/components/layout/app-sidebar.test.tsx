import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/i18n-wrapper";
import { UNREAD_CHANGED_EVENT } from "@/lib/email/thread-state";
import { AppSidebar } from "./app-sidebar";

const access = vi.hoisted(() => ({
  isAdmin: true,
  canUseCorreo: true,
  isVisitor: false,
  role: "Admin" as string | null,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/correo",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/session-access", () => ({
  useSessionAccess: () => access,
}));
vi.mock("@/components/layout/nav-chrome", () => ({
  useNavChrome: () => ({ open: false, close: vi.fn(), navId: "nav" }),
}));
vi.mock("@/lib/supabase/client", () => ({
  createSupabaseBrowserClient: vi.fn(),
}));
vi.mock("@/components/auth-flash-banner", () => ({ setAuthFlash: vi.fn() }));
vi.mock("@/components/i18n/locale-switcher", () => ({
  LocaleSwitcher: () => null,
}));

let inboxUnread = 4;

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  access.isAdmin = true;
  access.canUseCorreo = true;
  access.isVisitor = false;
  access.role = "Admin";
  inboxUnread = 4;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ ok: true, counts: { inbox: inboxUnread, archived: 1, trash: 0 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    ),
  );
});

describe("AppSidebar: contador de Correo", () => {
  it("Admin ve los no leídos de Recibidos y se refresca con el aviso", async () => {
    renderWithIntl(<AppSidebar />);
    const badge = await screen.findByTestId("correo-unread-badge");
    expect(badge.textContent).toBe("4");
    expect(badge.getAttribute("aria-label")).toBe("4 sin leer");
    expect(fetch).toHaveBeenCalledWith("/api/email/threads/unread-count");

    inboxUnread = 0;
    await act(async () => {
      window.dispatchEvent(new Event(UNREAD_CHANGED_EVENT));
    });
    await waitFor(() => expect(screen.queryByTestId("correo-unread-badge")).toBeNull());
  });

  it("Seller pide el contador de no leídos", async () => {
    access.isAdmin = false;
    access.canUseCorreo = true;
    renderWithIntl(<AppSidebar />);
    const badge = await screen.findByTestId("correo-unread-badge");
    expect(badge.textContent).toBe("4");
    expect(fetch).toHaveBeenCalledWith("/api/email/threads/unread-count");
  });

  it("Viewer no ve Correo ni pide el contador", async () => {
    access.isAdmin = false;
    access.canUseCorreo = false;
    renderWithIntl(<AppSidebar />);
    await screen.findByText("WORKSPACE");
    expect(screen.queryByText("Correo")).toBeNull();
    expect(screen.queryByText("Email")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByTestId("correo-unread-badge")).toBeNull();
  });

  it("muestra Asistente a usuarios con sesión y lo oculta al visitante de la demo", async () => {
    renderWithIntl(<AppSidebar />);
    const link = await screen.findByRole("link", { name: "Asistente", hidden: true });
    expect(link.getAttribute("href")).toBe("/asistente");
    cleanup();
    access.isVisitor = true;
    renderWithIntl(<AppSidebar />);
    await screen.findByText("WORKSPACE");
    expect(screen.queryByRole("link", { name: "Asistente", hidden: true })).toBeNull();
  });
});

describe("AppSidebar: Calendario", () => {
  it("Admin, Seller y Viewer ven el acceso a /calendario", () => {
    for (const role of ["Admin", "Seller", "Viewer"]) {
      cleanup();
      access.role = role;
      renderWithIntl(<AppSidebar />);
      const link = screen.getByRole("link", { name: "Calendario", hidden: true });
      expect(link.getAttribute("href")).toBe("/calendario");
    }
  });

  it("se oculta sin rol de calendario (p. ej. Dev) y para visitantes de la demo", () => {
    access.role = "Dev";
    renderWithIntl(<AppSidebar />);
    expect(screen.queryByRole("link", { name: "Calendario", hidden: true })).toBeNull();
    cleanup();
    access.role = "Viewer";
    access.isVisitor = true;
    renderWithIntl(<AppSidebar />);
    expect(screen.queryByRole("link", { name: "Calendario", hidden: true })).toBeNull();
  });
});
