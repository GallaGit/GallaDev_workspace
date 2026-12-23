"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, TriangleAlert } from "lucide-react";
import {
  extractLinks,
  needsLinkConfirmation,
  type LinkInfo,
  type LinkWarning,
} from "@/lib/email/link-safety";

const WARNING_KEYS: Record<LinkWarning, string> = {
  "sender-mismatch": "warnSender",
  "text-mismatch": "warnText",
  "ip-host": "warnIp",
  punycode: "warnPunycode",
};

function openExternal(href: string) {
  window.open(href, "_blank", "noopener,noreferrer");
}

/**
 * Enlaces del mensaje (HTML ya saneado) con su dominio real. Los enlaces del
 * iframe no navegan (sandbox vacío): se abren desde aquí. Si el dominio no
 * encaja con el remitente o con el texto visible, hay que confirmar. En Spam
 * (`disabled`) no se puede abrir ninguno.
 */
export function EmailLinks({
  html,
  senderAddress,
  disabled = false,
}: {
  html: string | null;
  senderAddress: string;
  disabled?: boolean;
}) {
  const t = useTranslations("correo.links");
  const links = useMemo(
    () => extractLinks(html, senderAddress),
    [html, senderAddress],
  );
  const [pending, setPending] = useState<string | null>(null);

  if (links.length === 0) return null;

  function onOpen(link: LinkInfo) {
    if (disabled) return;
    if (needsLinkConfirmation(link)) {
      setPending(link.href);
      return;
    }
    openExternal(link.href);
  }

  return (
    <div className="mt-3 border-t border-gris-200 pt-2 dark:border-gris-700" data-testid="email-links">
      <p className="mb-1 text-[11px] font-medium text-gris-500 dark:text-gris-400">
        {t("title", { count: links.length })}
        <span className="ml-1 font-normal">{t("hint")}</span>
      </p>
      <ul className="space-y-1.5">
        {links.map((link) => {
          const confirming = pending === link.href;
          return (
            <li
              key={`${link.href}\n${link.text}`}
              className="rounded border border-gris-200 bg-gris-50 p-2 text-[11px] dark:border-gris-700 dark:bg-gris-800"
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onOpen(link)}
                  aria-label={t("open", { domain: link.domain })}
                  title={disabled ? t("disabled") : link.href}
                  className="inline-flex max-w-full items-center gap-1 font-medium text-grafito hover:text-rojo disabled:pointer-events-none disabled:opacity-50 dark:text-gris-100"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                  <span className="truncate">{link.text || link.domain}</span>
                </button>
                <span className="text-gris-500 dark:text-gris-400">
                  {t("destination", { domain: link.domain })}
                </span>
                {disabled ? (
                  <span className="text-gris-400">{t("disabled")}</span>
                ) : null}
              </div>
              {link.warnings.length > 0 ? (
                <ul className="mt-1 space-y-0.5 text-amber-600 dark:text-amber-400">
                  {link.warnings.map((w) => (
                    <li key={w} className="flex items-center gap-1">
                      <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
                      {t(WARNING_KEYS[w])}
                    </li>
                  ))}
                </ul>
              ) : null}
              {confirming ? (
                <div role="alertdialog" aria-label={t("confirmTitle")} className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="font-medium text-error">{t("confirmTitle")}</span>
                  <button
                    type="button"
                    className="rounded bg-rojo px-2 py-0.5 text-blanco"
                    onClick={() => {
                      setPending(null);
                      openExternal(link.href);
                    }}
                  >
                    {t("confirmOpen")}
                  </button>
                  <button
                    type="button"
                    className="rounded border border-gris-300 px-2 py-0.5"
                    onClick={() => setPending(null)}
                  >
                    {t("cancel")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
