"use client";

import { useTranslations } from "next-intl";
import { ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  assessSender,
  domainOfAddress,
  senderAuthFromStored,
  type AuthVerdict,
  type SenderAssessment,
} from "@/lib/email/sender-auth";
import type { EmailMessage } from "./types";

export function assessMessage(message: EmailMessage): SenderAssessment {
  return assessSender({
    fromAddress: message.from_address,
    replyTo: message.reply_to_addresses ?? [],
    auth: senderAuthFromStored(message.auth_results),
  });
}

const TONE: Record<AuthVerdict, string> = {
  pass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  fail: "bg-error/10 text-error",
  neutral: "bg-gris-100 text-gris-600 dark:bg-gris-800 dark:text-gris-300",
  unknown: "bg-gris-100 text-gris-500 dark:bg-gris-800 dark:text-gris-400",
};

/** SPF / DKIM / DMARC de un mensaje recibido; «sin datos» si no hay (nunca es un fallo). */
export function SenderAuthRow({ message }: { message: EmailMessage }) {
  const t = useTranslations("correo.auth");
  const auth = senderAuthFromStored(message.auth_results);
  const assessment = assessMessage(message);
  const items: [string, AuthVerdict][] = [
    ["SPF", auth.spf],
    ["DKIM", auth.dkim],
    ["DMARC", auth.dmarc],
  ];
  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-1.5 text-[10px]"
      role="group"
      aria-label={t("title")}
      data-testid="sender-auth"
    >
      {items.map(([name, v]) => (
        <span
          key={name}
          data-verdict={v}
          className={cn("rounded px-1.5 py-0.5 font-medium", TONE[v])}
        >
          {name}: {t(v)}
        </span>
      ))}
      {assessment.suspicious ? (
        <span
          className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900 dark:bg-amber-900 dark:text-amber-100"
          aria-label={t("badgeAria")}
          data-testid="suspicious-badge"
        >
          {t("badge")}
        </span>
      ) : null}
    </div>
  );
}

/** Aviso visible si algún mensaje recibido del hilo es sospechoso. */
export function SuspiciousBanner({ messages }: { messages: EmailMessage[] }) {
  const t = useTranslations("correo.auth");
  const flagged = messages
    .filter((m) => m.direction === "inbound")
    .map((m) => ({ m, a: assessMessage(m) }))
    .filter((x) => x.a.suspicious);
  if (flagged.length === 0) return null;
  const reasons = Array.from(new Set(flagged.flatMap((x) => x.a.reasons)));
  const replyDomain = flagged
    .flatMap((x) => x.m.reply_to_addresses ?? [])
    .map((a) => domainOfAddress(a))
    .find(Boolean);
  return (
    <div
      role="alert"
      data-testid="suspicious-banner"
      className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <p className="flex items-center gap-2 font-semibold">
        <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
        {t("bannerTitle")}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-6">
        {reasons.map((r) => (
          <li key={r}>{t(`reason.${r}`, { domain: replyDomain ?? "" })}</li>
        ))}
      </ul>
    </div>
  );
}
