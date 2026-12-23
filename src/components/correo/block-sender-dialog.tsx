"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { readJsonResponse } from "@/lib/http/read-json";
import { senderDomain, type BlockKind } from "@/lib/email/blocklist";

/**
 * «Bloquear remitente»: dirección exacta o dominio completo. El correo
 * bloqueado no se descarta, va a Spam. Al confirmar, el llamador mueve el
 * hilo actual a Spam (`onBlocked`).
 */
export function BlockSenderDialog({
  open,
  onOpenChange,
  address,
  onBlocked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  address: string;
  onBlocked: () => void;
}) {
  const t = useTranslations("correo.block");
  const domain = senderDomain(address);
  const [kind, setKind] = useState<BlockKind>("address");
  const [saving, setSaving] = useState(false);

  async function confirm() {
    setSaving(true);
    try {
      const res = await fetch("/api/email/blocked-senders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          value: kind === "domain" ? domain : address.trim().toLowerCase(),
        }),
      });
      await readJsonResponse(res, t("error"));
      toast.success(t("done"));
      onOpenChange(false);
      onBlocked();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2 text-[13px]">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="block-kind"
              className="accent-rojo"
              checked={kind === "address"}
              onChange={() => setKind("address")}
            />
            {t("address", { address })}
          </label>
          {domain ? (
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="block-kind"
                className="accent-rojo"
                checked={kind === "domain"}
                onChange={() => setKind("domain")}
              />
              {t("domain", { domain })}
            </label>
          ) : null}
        </fieldset>
        <DialogFooter>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button size="sm" loading={saving} onClick={() => void confirm()}>
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
