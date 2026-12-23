"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * CC y CCO bajo demanda. Se muestran solos si ya tienen valor (borrador,
 * responder a todos); si no, se abren con los botones «CC» / «CCO», que son
 * botones normales (Tab, Intro y Espacio) y llevan el foco al campo abierto.
 */
export function useCopyFields(cc: string, bcc: string) {
  const [ccOpen, setCcOpen] = useState(false);
  const [bccOpen, setBccOpen] = useState(false);
  const [focus, setFocus] = useState<"cc" | "bcc" | null>(null);
  return {
    showCc: ccOpen || cc.trim() !== "",
    showBcc: bccOpen || bcc.trim() !== "",
    focus,
    toggleCc: (hasValue: boolean) => {
      if (hasValue) return;
      setCcOpen((v) => !v);
      setFocus("cc");
    },
    toggleBcc: (hasValue: boolean) => {
      if (hasValue) return;
      setBccOpen((v) => !v);
      setFocus("bcc");
    },
  };
}

export function CopyFieldsToggle({
  showCc,
  showBcc,
  ccHasValue,
  bccHasValue,
  onToggleCc,
  onToggleBcc,
  disabled,
  className,
}: {
  showCc: boolean;
  showBcc: boolean;
  ccHasValue: boolean;
  bccHasValue: boolean;
  onToggleCc: () => void;
  onToggleBcc: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("correo.compose");
  const base =
    "rounded border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rojo/40 disabled:opacity-50";
  const tone = (on: boolean) =>
    on
      ? "border-rojo/40 bg-rojo/10 text-rojo"
      : "border-gris-200 text-gris-600 hover:bg-gris-100 dark:border-gris-700 dark:text-gris-300 dark:hover:bg-gris-800";
  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)} role="group">
      <button
        type="button"
        className={cn(base, tone(showCc))}
        aria-pressed={showCc}
        aria-label={t("showCc")}
        title={ccHasValue ? undefined : t("showCc")}
        disabled={disabled || ccHasValue}
        onClick={onToggleCc}
      >
        {t("cc")}
      </button>
      <button
        type="button"
        className={cn(base, tone(showBcc))}
        aria-pressed={showBcc}
        aria-label={t("showBcc")}
        title={bccHasValue ? undefined : t("showBcc")}
        disabled={disabled || bccHasValue}
        onClick={onToggleBcc}
      >
        {t("bcc")}
      </button>
    </div>
  );
}
