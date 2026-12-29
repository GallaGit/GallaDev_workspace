"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSessionAccess } from "@/components/session-access";
import { parseHttpsMeetingUrl } from "@/lib/email/booking-confirmation-email";

/**
 * Ajustes → Sala de videollamada por defecto. Admin y Seller (los que aprueban
 * citas). Cada usuario edita solo la suya; el servidor toma el id de la sesión.
 */
export function SettingsMeetingRoom() {
  const t = useTranslations("settings.meetingRoomPanel");
  const { role, ready } = useSessionAccess();
  const allowed = role === "Admin" || role === "Seller";
  const [saved, setSaved] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!ready || !allowed) return;
    let cancelled = false;
    fetch("/api/profile/meeting-url")
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as { url?: string | null } | null;
        if (!res.ok || !data) throw new Error("load");
        return data.url ?? "";
      })
      .then((url) => {
        if (cancelled) return;
        setSaved(url);
        setValue(url);
      })
      .catch(() => !cancelled && setError(t("loadError")));
    return () => {
      cancelled = true;
    };
  }, [ready, allowed, t]);

  if (!ready || !allowed) return null;

  const dirty = value.trim() !== saved;

  async function save() {
    const trimmed = value.trim();
    setError(null);
    setNotice(null);
    if (trimmed && !parseHttpsMeetingUrl(trimmed)) {
      setError(t("invalid"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/profile/meeting-url", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed || null }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; url?: string | null } | null;
      if (!res.ok) {
        setError(data?.error || t("saveError"));
        return;
      }
      const next = data?.url ?? "";
      setSaved(next);
      setValue(next);
      setNotice(next ? t("saved") : t("cleared"));
    } catch {
      setError(t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label={t("title")} className="rounded-lg border border-border bg-panel p-4">
      <h3 className="text-sm font-semibold text-fg">{t("title")}</h3>
      <p className="mt-1 text-xs text-(--muted-fg)">{t("description")}</p>
      <div className="mt-3 space-y-2">
        <Input
          label={t("label")}
          id="default-meeting-url"
          type="url"
          value={value}
          placeholder={t("placeholder")}
          maxLength={2000}
          onChange={(e) => setValue(e.target.value)}
        />
        {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-success">{notice}</p> : null}
        <Button size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? t("saving") : t("save")}
        </Button>
      </div>
    </section>
  );
}
