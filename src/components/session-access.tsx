"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { SHARED_MAILBOX } from "@/lib/email/mailboxes";
import { isAdminRole, isAppRole, isLeadWriter, type AppRole } from "@/lib/auth";

export type SessionAccess = {
  role: AppRole | null;
  ready: boolean;
  canWriteLeads: boolean;
  /** Admin o Seller: pueden abrir y usar /correo. */
  canUseCorreo: boolean;
  isAdmin: boolean;
  userId: string | null;
  /** Sesión de demo: no es Admin, Seller ni Viewer. */
  isVisitor: boolean;
  /** Autenticado sin rol de app. No puede leer leads. */
  pending: boolean;
  /** Buzón personal `<local>@galladev.com` de la cuenta, si tiene. */
  companyMailbox: string | null;
  /** Buzones que /correo muestra y permite usar (compartido + personal). */
  allowedMailboxes: string[];
};

const LOCKED: SessionAccess = {
  role: null,
  ready: false,
  canWriteLeads: false,
  canUseCorreo: false,
  isAdmin: false,
  userId: null,
  isVisitor: false,
  pending: false,
  companyMailbox: null,
  allowedMailboxes: [],
};

const SessionAccessContext = createContext<SessionAccess>(LOCKED);

export function SessionAccessProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [access, setAccess] = useState<{
    path: string;
    value: SessionAccess;
  }>({ path: "", value: LOCKED });

  useEffect(() => {
    if (pathname === "/login") return;

    let cancelled = false;
    fetch("/api/session")
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          id?: unknown;
          role?: unknown;
          visitor?: unknown;
          companyMailbox?: unknown;
          code?: unknown;
        } | null;
        if (!res.ok) {
          return data?.code === "no_profile" ? { pending: true as const } : null;
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const role = data && "role" in data ? data.role : undefined;
        const companyMailbox =
          data && "companyMailbox" in data && typeof data.companyMailbox === "string"
            ? data.companyMailbox
            : null;
        const value: SessionAccess =
          data && "pending" in data && data.pending === true
            ? {
                role: null,
                ready: true,
                canWriteLeads: false,
                canUseCorreo: false,
                isAdmin: false,
                userId: null,
                isVisitor: false,
                pending: true,
                companyMailbox: null,
                allowedMailboxes: [],
              }
            : data && "visitor" in data && data.visitor === true
            ? {
                role: null,
                ready: true,
                canWriteLeads: false,
                canUseCorreo: false,
                isAdmin: false,
                userId: null,
                isVisitor: true,
                pending: false,
                companyMailbox: null,
                allowedMailboxes: [],
              }
            : isAppRole(role)
              ? {
                  role,
                  ready: true,
                  canWriteLeads: isLeadWriter(role),
                  canUseCorreo: isLeadWriter(role),
                  isAdmin: isAdminRole(role),
                  userId:
                    data && "id" in data && typeof data.id === "string"
                      ? data.id
                      : null,
                  isVisitor: false,
                  pending: false,
                  companyMailbox,
                  allowedMailboxes: isLeadWriter(role)
                    ? [SHARED_MAILBOX, ...(companyMailbox ? [companyMailbox] : [])]
                    : [],
                }
              : { ...LOCKED, ready: true };
        setAccess({ path: pathname, value });
      })
      .catch(() => {
        if (!cancelled) {
          setAccess({ path: pathname, value: { ...LOCKED, ready: true } });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const value =
    pathname === "/login"
      ? { ...LOCKED, ready: true }
      : access.path === pathname
        ? access.value
        : LOCKED;

  return (
    <SessionAccessContext.Provider value={value}>
      {children}
    </SessionAccessContext.Provider>
  );
}

export function useSessionAccess(): SessionAccess {
  return useContext(SessionAccessContext);
}
