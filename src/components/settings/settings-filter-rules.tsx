"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSessionAccess } from "@/components/session-access";
import { readJsonResponse } from "@/lib/http/read-json";
import {
  FILTER_ACTIONS,
  FILTER_FIELDS,
  FILTER_VALUE_MAX,
  FILTER_VALUE_MIN,
  type FilterAction,
  type FilterField,
  type FilterRule,
} from "@/lib/email/filter-rules";

const selectClass =
  "h-9 rounded-md border border-gris-300 bg-blanco px-2 text-sm text-grafito dark:border-gris-600 dark:bg-gris-800 dark:text-gris-100";

type Draft = { field: FilterField; value: string; action: FilterAction };
const EMPTY: Draft = { field: "sender", value: "", action: "spam" };

/**
 * Ajustes → Reglas de Correo. Admin y Seller (los mismos roles que usan
 * Correo). «Si remitente / dominio / asunto contiene X → Spam o Papelera»,
 * aplicadas al recibir el correo.
 */
export function SettingsFilterRules() {
  const t = useTranslations("settings.rulesPanel");
  const { canUseCorreo, ready } = useSessionAccess();
  const [items, setItems] = useState<FilterRule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready || !canUseCorreo) return;
    let cancelled = false;
    fetch("/api/email/filter-rules")
      .then((res) => readJsonResponse<{ rules?: FilterRule[] }>(res, t("loadError")))
      .then((data) => {
        if (!cancelled) setItems(data.rules ?? []);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : t("loadError"));
      });
    return () => {
      cancelled = true;
    };
  }, [ready, canUseCorreo, t]);

  if (!ready || !canUseCorreo) return null;

  const valueOk = draft.value.trim().length >= FILTER_VALUE_MIN;

  async function save() {
    if (!valueOk || busy) return;
    setBusy(true);
    try {
      const editing = editingId !== null;
      const res = await fetch(
        editing
          ? `/api/email/filter-rules?id=${encodeURIComponent(editingId)}`
          : "/api/email/filter-rules",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        },
      );
      const data = await readJsonResponse<{ rule?: FilterRule }>(res, t("saveError"));
      const rule = data.rule;
      if (rule) {
        setItems((prev) =>
          editing
            ? (prev ?? []).map((x) => (x.id === rule.id ? rule : x))
            : [...(prev ?? []), rule],
        );
      }
      setDraft(EMPTY);
      setEditingId(null);
      toast.success(editing ? t("updated") : t("created"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("saveError"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(rule: FilterRule) {
    try {
      const res = await fetch(
        `/api/email/filter-rules?id=${encodeURIComponent(rule.id)}`,
        { method: "DELETE" },
      );
      await readJsonResponse(res, t("deleteError"));
      setItems((prev) => (prev ?? []).filter((x) => x.id !== rule.id));
      if (editingId === rule.id) {
        setEditingId(null);
        setDraft(EMPTY);
      }
      toast.success(t("deleted"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("deleteError"));
    }
  }

  function startEdit(rule: FilterRule) {
    setEditingId(rule.id);
    setDraft({ field: rule.field, value: rule.value, action: rule.action });
  }

  return (
    <section
      aria-labelledby="filter-rules-title"
      className="rounded-lg border border-gris-200 p-4 dark:border-gris-700"
    >
      <h3 id="filter-rules-title" className="text-sm font-semibold">
        {t("title")}
      </h3>
      <p className="mt-1 text-[12px] text-gris-500 dark:text-gris-400">
        {t("description")}
      </p>

      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="text-[12px] font-medium text-gris-600 dark:text-gris-300">
          {t("ifLabel")}
          <select
            className={`${selectClass} mt-1 block`}
            value={draft.field}
            onChange={(e) => setDraft({ ...draft, field: e.target.value as FilterField })}
          >
            {FILTER_FIELDS.map((f) => (
              <option key={f} value={f}>
                {t(`field.${f}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-40 flex-1 text-[12px] font-medium text-gris-600 dark:text-gris-300">
          {t("valueLabel")}
          <Input
            className="mt-1"
            value={draft.value}
            maxLength={FILTER_VALUE_MAX}
            placeholder={t("valuePlaceholder")}
            onChange={(e) => setDraft({ ...draft, value: e.target.value })}
          />
        </label>
        <label className="text-[12px] font-medium text-gris-600 dark:text-gris-300">
          {t("thenLabel")}
          <select
            className={`${selectClass} mt-1 block`}
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value as FilterAction })}
          >
            {FILTER_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {t(`action.${a}`)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm" disabled={!valueOk || busy}>
          {editingId ? t("save") : t("add")}
        </Button>
        {editingId ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditingId(null);
              setDraft(EMPTY);
            }}
          >
            {t("cancel")}
          </Button>
        ) : null}
      </form>
      <p className="mt-1 text-[11px] text-gris-500 dark:text-gris-400">
        {t("hint", { min: FILTER_VALUE_MIN })}
      </p>

      {error ? (
        <p role="alert" className="mt-2 text-[12px] text-error">
          {error}
        </p>
      ) : items === null ? null : items.length === 0 ? (
        <p className="mt-2 text-[12px] text-gris-500">{t("empty")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-gris-200 dark:divide-gris-700">
          {items.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center gap-2 py-1.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate">
                {t("ruleText", {
                  field: t(`field.${rule.field}`),
                  value: rule.value,
                  action: t(`action.${rule.action}`),
                })}
              </span>
              <Button
                variant="secondary"
                size="sm"
                aria-label={t("editAria", { value: rule.value })}
                onClick={() => startEdit(rule)}
              >
                {t("edit")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-label={t("deleteAria", { value: rule.value })}
                onClick={() => void remove(rule)}
              >
                {t("delete")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
