"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  CONFIDENCE_LEVELS,
  PROVINCES,
  SERVICES,
  type Lead,
  type LeadPatch,
} from "@/lib/domain/lead";
import { normalizeWebsiteUrl } from "@/lib/leads/validate-lead";
import { validateLeadPatch } from "@/lib/leads/validate-lead-patch";
import { cn } from "@/lib/utils";

type FormState = {
  companyName: string;
  website: string;
  address: string;
  city: string;
  postalCode: string;
  province: string;
  employees: string;
  services: string[];
  software: string;
  email: string;
  emailCommercial: string;
  emailManager: string;
  phone: string;
  linkedin: string;
  manager: string;
  role: string;
  confidence: string;
  source: string;
  nextFollowUp: string;
};

type Errors = Record<string, string>;

function formFromLead(lead: Lead): FormState {
  return {
    companyName: lead.companyName ?? "",
    website: lead.website ?? "",
    address: lead.address ?? "",
    city: lead.city ?? "",
    postalCode: lead.postalCode ?? "",
    province: lead.province ?? "",
    employees: lead.employees == null ? "" : String(lead.employees),
    services: lead.services ?? [],
    software: lead.software ?? "",
    email: lead.email ?? "",
    emailCommercial: lead.emailCommercial ?? "",
    emailManager: lead.emailManager ?? "",
    phone: lead.phone ?? "",
    linkedin: lead.linkedin ?? "",
    manager: lead.manager ?? "",
    role: lead.role ?? "",
    confidence: lead.confidence ?? "",
    source: lead.source ?? "",
    nextFollowUp: lead.nextFollowUp?.slice(0, 10) ?? "",
  };
}

const TEXT_FIELDS = [
  "address",
  "city",
  "postalCode",
  "software",
  "email",
  "emailCommercial",
  "emailManager",
  "phone",
  "manager",
  "role",
  "source",
  "province",
  "confidence",
] as const;

const URL_FIELDS = ["website", "linkedin"] as const;

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function sameServices(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((s) => set.has(s));
}

function buildPatch(
  lead: Lead,
  form: FormState,
): { patch: Record<string, unknown>; errors: Errors } {
  const patch: Record<string, unknown> = {};
  const errors: Errors = {};
  const current = formFromLead(lead);

  const company = form.companyName.trim();
  if (company !== (lead.companyName ?? "").trim() || company === "") {
    patch.companyName = company;
  }

  for (const key of TEXT_FIELDS) {
    const next = emptyToNull(form[key]);
    if (next !== emptyToNull(current[key])) patch[key] = next;
  }

  for (const key of URL_FIELDS) {
    const raw = emptyToNull(form[key]);
    if (raw === emptyToNull(current[key])) continue;
    patch[key] = raw === null ? null : (normalizeWebsiteUrl(raw) ?? raw);
  }

  const employeesRaw = form.employees.trim();
  if (employeesRaw !== current.employees) {
    if (employeesRaw === "") {
      patch.employees = null;
    } else {
      const n = Number(employeesRaw);
      patch.employees = n;
      if (!Number.isInteger(n) || n < 0) errors.employees = "invalid";
    }
  }

  if (!sameServices(form.services, current.services)) {
    patch.services = form.services;
  }

  if (form.nextFollowUp !== current.nextFollowUp) {
    patch.nextFollowUp = form.nextFollowUp === "" ? null : form.nextFollowUp;
  }

  return { patch, errors };
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-0.5 text-[11px] text-red-400">{message}</p>;
}

function Label({
  children,
  required,
  htmlFor,
}: {
  children: React.ReactNode;
  required?: boolean;
  htmlFor?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1 block text-[11px] font-medium text-(--muted-fg)"
    >
      {children}
      {required ? <span className="text-red-400"> *</span> : null}
    </label>
  );
}

const SELECT_CLASS =
  "flex h-8 w-full rounded-md border border-(--border) bg-(--bg) px-2.5 text-sm";

export function EditLeadDialog({
  lead,
  open,
  onOpenChange,
  onSaved,
}: {
  lead: Lead;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (lead: Lead) => void;
}) {
  const t = useTranslations("leads.edit");
  const tProvince = useTranslations("province");
  const tService = useTranslations("service");
  const tConfidence = useTranslations("confidence");
  const [form, setForm] = useState<FormState>(() => formFromLead(lead));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(formFromLead(lead));
      setErrors({});
      setSaving(false);
    }
  }

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      delete next._form;
      return next;
    });
  }

  function toggleService(name: string) {
    setField(
      "services",
      form.services.includes(name)
        ? form.services.filter((s) => s !== name)
        : [...form.services, name],
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const { patch, errors: localErrors } = buildPatch(lead, form);
    const errs: Errors = {};
    if ("companyName" in patch && patch.companyName === "") {
      errs.companyName = t("companyRequired");
    }
    if (localErrors.employees) errs.employees = t("employeesInvalid");

    if (Object.keys(patch).length === 0) {
      onOpenChange(false);
      return;
    }

    const validation = validateLeadPatch(patch as LeadPatch);
    if (!validation.ok) {
      for (const [k, v] of Object.entries(validation.fieldErrors)) {
        errs[k] ??= v;
      }
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.error(t("reviewFields"));
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        const serverErrors: Errors = { ...(data.fieldErrors ?? {}) };
        if (
          Object.keys(serverErrors).length === 0 &&
          typeof data.error === "string"
        ) {
          serverErrors._form = data.error;
        }
        setErrors(serverErrors);
        throw new Error(data.error || t("saveFailed"));
      }
      onSaved(data.lead as Lead);
      toast.success(t("saved"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  function textInput(
    key: keyof FormState & string,
    label: string,
    type = "text",
  ) {
    return (
      <div>
        <Label htmlFor={`edit-${key}`}>{label}</Label>
        <Input
          id={`edit-${key}`}
          type={type}
          value={form[key as keyof FormState] as string}
          onChange={(e) =>
            setField(key as keyof FormState, e.target.value as never)
          }
          aria-invalid={Boolean(errors[key])}
        />
        <FieldError message={errors[key]} />
      </div>
    );
  }

  const sectionTitle =
    "text-xs font-semibold uppercase tracking-wide text-(--muted-fg)";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>

        <form onSubmit={onSubmit} className="mt-3 space-y-4" noValidate>
          {errors._form ? (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {errors._form}
            </div>
          ) : null}

          <section className="space-y-2">
            <h3 className={sectionTitle}>{t("companySection")}</h3>
            <div>
              <Label htmlFor="edit-companyName" required>
                {t("company")}
              </Label>
              <Input
                id="edit-companyName"
                value={form.companyName}
                onChange={(e) => setField("companyName", e.target.value)}
                aria-invalid={Boolean(errors.companyName)}
              />
              <FieldError message={errors.companyName} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {textInput("website", t("website"))}
              {textInput("software", t("software"))}
              {textInput("address", t("address"))}
              {textInput("city", t("city"))}
              {textInput("postalCode", t("postalCode"))}
              <div>
                <Label htmlFor="edit-province">{t("province")}</Label>
                <select
                  id="edit-province"
                  className={SELECT_CLASS}
                  value={form.province}
                  onChange={(e) => setField("province", e.target.value)}
                >
                  <option value="">—</option>
                  {PROVINCES.map((p) => (
                    <option key={p} value={p}>
                      {tProvince(p)}
                    </option>
                  ))}
                </select>
                <FieldError message={errors.province} />
              </div>
              <div>
                <Label htmlFor="edit-employees">{t("employees")}</Label>
                <Input
                  id="edit-employees"
                  type="number"
                  min={0}
                  step={1}
                  value={form.employees}
                  onChange={(e) => setField("employees", e.target.value)}
                  aria-invalid={Boolean(errors.employees)}
                />
                <FieldError message={errors.employees} />
              </div>
            </div>
            <div>
              <Label>{t("services")}</Label>
              <div className="flex flex-wrap gap-1.5">
                {SERVICES.map((s) => {
                  const active = form.services.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleService(s)}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[11px]",
                        active
                          ? "border-(--accent) bg-(--accent)/15"
                          : "border-(--border) text-(--muted-fg)",
                      )}
                    >
                      {tService(s)}
                    </button>
                  );
                })}
              </div>
              <FieldError message={errors.services} />
            </div>
          </section>

          <section className="space-y-2">
            <h3 className={sectionTitle}>{t("contactSection")}</h3>
            <div className="grid grid-cols-2 gap-2">
              {textInput("email", t("email"), "email")}
              {textInput("phone", t("phone"))}
              {textInput("emailCommercial", t("emailCommercial"), "email")}
              {textInput("emailManager", t("emailManager"), "email")}
              {textInput("manager", t("manager"))}
              {textInput("role", t("role"))}
              {textInput("linkedin", t("linkedin"))}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className={sectionTitle}>{t("crmSection")}</h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="edit-confidence">{t("confidence")}</Label>
                <select
                  id="edit-confidence"
                  className={SELECT_CLASS}
                  value={form.confidence}
                  onChange={(e) => setField("confidence", e.target.value)}
                >
                  <option value="">—</option>
                  {CONFIDENCE_LEVELS.map((c) => (
                    <option key={c} value={c}>
                      {tConfidence(c)}
                    </option>
                  ))}
                </select>
                <FieldError message={errors.confidence} />
              </div>
              {textInput("source", t("source"))}
              {textInput("nextFollowUp", t("nextFollowUp"), "date")}
            </div>
          </section>

          <div className="flex justify-end gap-2 border-t border-(--border) pt-3">
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t("saving") : t("submit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
