"use client";

import { useTranslations } from "next-intl";
import { Inbox, PenSquare } from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ComposeDialog } from "@/components/correo/compose-dialog";
import { CORREO_SIDEBAR_ID } from "@/components/correo/correo-sidebar";
import { useCorreoWorkspaceOptional } from "@/components/correo/correo-workspace";
import { ThreadView } from "@/components/correo/thread-view";

/**
 * Área ancha del módulo: solo el hilo abierto, la redacción o un estado vacío.
 * La lista y las carpetas viven en la barra de correo (CorreoSidebar).
 */
export function CorreoContent() {
  const t = useTranslations("correo");
  const ws = useCorreoWorkspaceOptional();

  if (!ws) {
    return (
      <>
        <Topbar title={t("title")} subtitle={t("subtitle")} />
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <p className="text-sm text-gris-500 dark:text-gris-400">
            {t("noAccess")}
          </p>
        </div>
      </>
    );
  }

  const {
    composeOpen,
    composeMinimized,
    selectedThread,
    selectedPending,
    drawerOpen,
    setDrawerOpen,
    folder,
  } = ws;

  return (
    <>
      <Topbar
        title={t("title")}
        subtitle={t("subtitle")}
        menu={{
          open: drawerOpen,
          onToggle: () => setDrawerOpen(!drawerOpen),
          controlsId: CORREO_SIDEBAR_ID,
          openLabel: t("openList"),
          closeLabel: t("closeList"),
        }}
      />
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-testid="correo-content"
      >
        {composeOpen ? (
          <div
            className={
              composeMinimized ? "hidden" : "flex min-h-0 flex-1 flex-col"
            }
            data-testid="compose-panel"
          >
            <ComposeDialog
              key={`compose-${ws.composeSession}`}
              variant="inline"
              open
              onOpenChange={(open) => {
                if (!open) ws.setComposeMinimized(false);
                ws.setComposeOpen(open);
              }}
              onMinimize={() => ws.setComposeMinimized(true)}
              defaultMailboxAddress={ws.account}
              initialDraft={ws.editingDraft}
              onSent={ws.handleSent}
              onDraftSaved={ws.handleDraftSaved}
            />
          </div>
        ) : null}
        {composeOpen && !composeMinimized ? null : selectedThread ? (

          <ThreadView
            key={selectedThread.id}
            thread={selectedThread}
            onMarkRead={ws.handleMarkRead}
            onLinkLead={ws.handleLinkLead}
            onStateChange={(patch) =>
              void ws.applyState([selectedThread.id], patch)
            }
          />
        ) : selectedPending ? (
          <div className="space-y-4 p-4">
            <Skeleton variant="card" lines={4} />
            <Skeleton variant="card" lines={4} />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-gris-500 dark:text-gris-400">
              {folder === "drafts" ? t("openDraftHint") : t("selectThread")}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="md:hidden"
              onClick={() => setDrawerOpen(true)}
            >
              <Inbox className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("openList")}
            </Button>
          </div>
        )}
        {composeOpen && composeMinimized ? (
          <button
            type="button"
            onClick={() => ws.setComposeMinimized(false)}
            className="order-last flex shrink-0 items-center gap-2 border-t border-gris-200 bg-blanco px-4 py-2.5 text-left text-[13px] font-medium text-grafito shadow-[0_-2px_8px_rgba(0,0,0,0.08)] dark:border-gris-700 dark:bg-gris-900 dark:text-gris-100 md:hidden"
            aria-label={t("compose.restore")}
            data-testid="compose-restore"
          >
            <PenSquare className="h-4 w-4 text-rojo" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {t("compose.minimizedBar")}
            </span>
          </button>
        ) : null}
      </div>
    </>
  );
}
