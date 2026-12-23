"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSessionAccess } from "@/components/session-access";
import { readJsonResponse } from "@/lib/http/read-json";
import type { BlockedSender } from "@/lib/email/blocklist";

/**
 * Ajustes → Remitentes bloqueados. Admin y Seller (los mismos roles que
 * usan Correo). Lista y desbloquea; bloquear se hace desde un hilo.
 */
export function SettingsBlockedSenders() {
  const t = useTranslations("settings.blockedPanel");
  const { canUseCorreo, ready } = useSessionAccess();
  const [items, setItems] = useState<BlockedSender[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || !canUseCorreo) return;
    let cancelled = false;
    fetch("/api/email/blocked-senders")
      .then((res) => readJsonResponse<{ blocked?: BlockedSender[] }>(res, t("loadError")))
      .then((data) => {
        if (!cancelled) setItems(data.blocked ?? []);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : t("loadError"));
      });
    return () => {
      cancelled = true;
    };
  }, [ready, canUseCorreo, t]);

  if (!ready || !canUseCorreo) return null;

  async function unblock(item: BlockedSender) {
    try {
      const res = await fetch(
        `/api/email/blocked-senders?id=${encodeURIComponent(item.id)}`,
        { method: "DELETE" },
      );
      await readJsonResponse(res, t("unblockError"));
      setItems((prev) => (prev ?? []).filter((x) => x.id !== item.id));
      toast.success(t("unblocked"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("unblockError"));
    }
  }

  return (
    <section
      aria-labelledby="blocked-senders-title"
      className="rounded-lg border border-gris-200 p-4 dark:border-gris-700"
    >
      <h3 id="blocked-senders-title" className="text-sm font-semibold">
        {t("title")}
      </h3>
      <p className="mt-1 text-[12px] text-gris-500 dark:text-gris-400">
        {t("description")}
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-error">
          {error}
        </p>
      ) : items === null ? null : items.length === 0 ? (
        <p className="mt-2 text-[12px] text-gris-500">{t("empty")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-gris-200 dark:divide-gris-700">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 py-1.5 text-[13px]">
              <span className="rounded bg-gris-100 px-1.5 text-[10px] font-medium text-gris-600 dark:bg-gris-800 dark:text-gris-300">
                {item.kind === "domain" ? t("domain") : t("address")}
              </span>
              {item.source === "learned" ? (
                <span
                  className="rounded bg-amber-100 px-1.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100"
                  title={t("learnedHint")}
                  data-testid="learned-badge"
                >
                  {t("learned")}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate">{item.value}</span>
              <Button
                variant="secondary"
                size="sm"
                aria-label={t("unblockAria", { value: item.value })}
                onClick={() => void unblock(item)}
              >
                {t("unblock")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
