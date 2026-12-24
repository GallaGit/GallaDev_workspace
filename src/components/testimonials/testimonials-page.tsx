"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type {
  Testimonial,
  TestimonialAction,
  TestimonialStatus,
} from "@/lib/testimonials/types";

type Tab = TestimonialStatus;
const TABS: readonly Tab[] = ["pending", "approved", "rejected"];
const TAB_KEY = {
  pending: "tabPending",
  approved: "tabApproved",
  rejected: "tabRejected",
} as const;
const RESULT_STATUS: Record<Exclude<TestimonialAction, "delete">, Tab> = {
  approve: "approved",
  reject: "rejected",
};
const DONE_KEY = {
  approve: "approved",
  reject: "rejected",
  delete: "deleted",
} as const;

type LoadError = { code: string; missing?: string; status?: number };

async function readError(res: Response): Promise<LoadError> {
  try {
    const body = (await res.json()) as {
      code?: string;
      missing?: string;
    };
    return { code: body.code ?? "unknown", missing: body.missing, status: res.status };
  } catch {
    return { code: "unknown", status: res.status };
  }
}

export function TestimonialsPage() {
  const t = useTranslations("testimonials");
  const format = useFormatter();
  const [items, setItems] = useState<Testimonial[]>([]);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [tab, setTab] = useState<Tab>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Testimonial | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/testimonials?status=all", {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await readError(res);
        setError(res.status === 403 ? { code: "forbidden" } : err);
        setItems([]);
        return;
      }
      const body = (await res.json()) as {
        demo?: boolean;
        testimonials: Testimonial[];
      };
      setItems(body.testimonials);
      setDemo(body.demo === true);
      setError(null);
    } catch {
      setError({ code: "unreachable" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { pending: 0, approved: 0, rejected: 0 };
    for (const item of items) c[item.status] += 1;
    return c;
  }, [items]);

  const visible = useMemo(
    () =>
      items
        .filter((i) => i.status === tab)
        .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    [items, tab],
  );

  async function act(item: Testimonial, action: TestimonialAction) {
    setBusyId(item.id);
    try {
      const res = await fetch("/api/testimonials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, action }),
      });
      if (!res.ok) {
        const err = await readError(res);
        toast.error(t("actionError"), { description: errorText(err) });
        return;
      }
      toast.success(t(DONE_KEY[action]));
      const body = (await res.json().catch(() => ({}))) as { demo?: boolean };
      if (body.demo) {
        setItems((prev) =>
          action === "delete"
            ? prev.filter((i) => i.id !== item.id)
            : prev.map((i) =>
                i.id === item.id ? { ...i, status: RESULT_STATUS[action] } : i,
              ),
        );
      } else {
        await load();
      }
    } catch {
      toast.error(t("actionError"), { description: errorText({ code: "unreachable" }) });
    } finally {
      setBusyId(null);
      setConfirmDelete(null);
    }
  }

  function errorText(err: LoadError): string {
    const known = [
      "not_configured",
      "unauthorized",
      "landing_unconfigured",
      "bad_response",
      "unreachable",
      "upstream_error",
      "forbidden",
    ];
    const code = known.includes(err.code) ? err.code : "unknown";
    return t(`errors.${code}` as "errors.unknown", {
      missing: err.missing ?? "TESTIMONIALS_ADMIN_SECRET",
      status: err.status ?? 0,
    });
  }

  function formatDate(value: string | null) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return format.dateTime(d, { dateStyle: "medium" });
  }

  return (
    <>
      <Topbar title={t("title")} />
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-sm text-(--muted-fg)">{t("description")}</p>
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? t("refreshing") : t("refresh")}
          </Button>
        </div>

        {demo ? (
          <p
            className="mb-4 rounded-md border border-(--border) bg-muted px-3 py-2 text-[13px] text-(--muted-fg)"
            data-testid="testimonials-demo-notice"
          >
            {t("demoNotice")}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mb-4 rounded-md border border-red-400/40 px-3 py-2 text-sm text-red-400"
            data-testid="testimonials-error"
          >
            {errorText(error)}
          </p>
        ) : (
          <>
            <div role="tablist" className="mb-4 flex gap-1 border-b border-(--border)">
              {TABS.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={cn(
                    "-mb-px border-b-2 px-3 py-2 text-[13px] transition-colors",
                    tab === key
                      ? "border-rojo text-fg"
                      : "border-transparent text-muted-fg hover:text-fg",
                  )}
                >
                  {t(TAB_KEY[key])}
                  {key === "pending" ? (
                    <span
                      className="ml-1.5 rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-fg tabular-nums"
                      aria-label={t("pendingCount", { count: counts.pending })}
                      data-testid="testimonials-pending-count"
                    >
                      {counts.pending}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            {loading && items.length === 0 ? (
              <p className="text-sm text-(--muted-fg)">{t("loading")}</p>
            ) : null}
            {!loading && visible.length === 0 ? (
              <p className="text-sm text-(--muted-fg)">{t("empty")}</p>
            ) : null}

            <ul className="space-y-3">
              {visible.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-(--border) bg-(--card,transparent) p-4"
                  data-testid="testimonial-card"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-fg">
                        {item.name || t("unnamed")}
                      </span>
                      <span className="ml-2 text-[13px] text-(--muted-fg)">
                        {item.company || t("noCompany")}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[12px] text-(--muted-fg)">
                      {item.lang ? (
                        <span className="rounded bg-muted px-1.5 py-0.5 uppercase">
                          {item.lang}
                        </span>
                      ) : null}
                      <span>{formatDate(item.createdAt)}</span>
                    </div>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm text-fg">
                    {item.text}
                  </p>
                  <div className="mt-3 text-[12px] text-(--muted-fg)">
                    {item.email}
                    {item.consent === false ? ` · ${t("noConsent")}` : ""}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.status !== "approved" ? (
                      <Button
                        size="sm"
                        variant="success"
                        disabled={busyId !== null}
                        onClick={() => void act(item, "approve")}
                      >
                        {t("approve")}
                      </Button>
                    ) : null}
                    {item.status !== "rejected" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId !== null}
                        onClick={() => void act(item, "reject")}
                      >
                        {t("reject")}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busyId !== null}
                      onClick={() => setConfirmDelete(item)}
                    >
                      {t("delete")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <Dialog
        open={Boolean(confirmDelete)}
        onOpenChange={(open) => {
          if (!open && busyId === null) setConfirmDelete(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{t("deleteTitle")}</DialogTitle>
          <DialogDescription>
            {t("deleteDescription", {
              name: confirmDelete?.name || t("unnamed"),
            })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={busyId !== null}
              onClick={() => setConfirmDelete(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={busyId !== null}
              onClick={() => confirmDelete && void act(confirmDelete, "delete")}
            >
              {busyId !== null ? t("deleting") : t("delete")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
