import type { SessionUser } from "@/lib/auth";

export const ADMIN_OCIEL: SessionUser = {
  id: "admin-ociel",
  email: "ociel.galla@example.com",
  role: "Admin",
  companyMailbox: "ociel@galladev.com",
};

export const SELLER_PEDRO: SessionUser = {
  id: "seller-pedro",
  email: "pedro@example.com",
  role: "Seller",
  companyMailbox: "pedro@galladev.com",
};

export const SELLER_NO_MAILBOX: SessionUser = {
  id: "seller-none",
  email: "none@example.com",
  role: "Seller",
  companyMailbox: null,
};

let current: SessionUser = ADMIN_OCIEL;

/** Actor que devuelve el mock de requireCorreoActor en los tests de rutas. */
export function setTestActor(user: SessionUser): void {
  current = user;
}

/** Mock de `@/lib/api-auth` para rutas de correo: deriva el actor de `requireCorreoAccess`. */
export function correoAuthMock(
  requireCorreoAccess: () => Promise<Response | null>,
  extra: Record<string, unknown> = {},
) {
  return {
    requireCorreoAccess,
    requireCorreoActor: async () => {
      const denied = await requireCorreoAccess();
      return denied
        ? { actor: null, denied }
        : { actor: current, denied: null };
    },
    ...extra,
  };
}
