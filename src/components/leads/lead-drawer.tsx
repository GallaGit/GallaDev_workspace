"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  ExternalLink,
  Link2,
  MapPin,
  Mail,
  Phone,
  Copy,
  Star,
  Trash2,
  ScanSearch,
  Loader2,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EditLeadDialog } from "@/components/leads/edit-lead-dialog";
import { EmailEditor } from "@/components/leads/email-editor";
import { AiAnalysisPanel } from "@/components/leads/ai-analysis-panel";
import { LeadHistorySection } from "@/components/audit/lead-history-section";
import { LeadEventsSection } from "@/components/calendar/lead-events-section";
import { LeadEmailsSection } from "@/components/leads/lead-emails-section";
import { resolvePainAnalysis } from "@/lib/ai/pain-analysis";
import { LEAD_STATUSES, type Lead, type LeadStatus } from "@/lib/domain/lead";
import {
  OBSERVACIONES_SOFT_LIMIT,
  combineNotes,
} from "@/lib/utils/email-plain";
import { pickLeadEmail } from "@/lib/utils/gmail-compose";
import { defaultMailbox } from "@/lib/email/mailboxes";
import { statusColor, useUiStore } from "@/store/ui-store";
import { useSessionAccess } from "@/components/session-access";
import type { TeamMember } from "@/app/api/team/route";
import { resolveResponsibleLabel } from "@/lib/leads/responsible-label";
import { leadStatusLabel } from "@/lib/i18n/lead-status-label";

function isGenericNetworkError(message: string): boolean {
  return /failed to fetch|network|timeout|aborterror/i.test(message);
}

type AnalyzeResponse = {
  error?: unknown;
  code?: unknown;
  lead?: Lead;
  analysis?: unknown;
  activity?: { at: string; type: string; message: string }[];
  empty?: boolean;
  notionUpdated?: boolean;
};

function analyzeErrorMessage(
  data: {
    error?: unknown;
    code?: unknown;
  },
  fallback: string,
): string {
  if (data.error && typeof data.error === "object") {
    const err = data.error as { message?: unknown; code?: unknown };
    if (typeof err.message === "string" && err.message.trim()) {
      return err.message;
    }
  }
  if (typeof data.error === "string" && data.error.trim()) return data.error;
  return fallback;
}

export function LeadDrawer() {
  const {
    selectedLeadId,
    setSelectedLeadId,
    leads,
    upsertLead,
    removeLead,
  } = useUiStore();

  if (!selectedLeadId) return null;

  return (
    <LeadDrawerBody
      key={selectedLeadId}
      selectedLeadId={selectedLeadId}
      setSelectedLeadId={setSelectedLeadId}
      leads={leads}
      upsertLead={upsertLead}
      removeLead={removeLead}
    />
  );
}

function LeadDrawerBody({
  selectedLeadId,
  setSelectedLeadId,
  leads,
  upsertLead,
  removeLead,
}: {
  selectedLeadId: string;
  setSelectedLeadId: (id: string | null) => void;
  leads: Lead[];
  upsertLead: (lead: Lead) => void;
  removeLead: (id: string) => void;
}) {
  const t = useTranslations("leads.drawer");
  const tStatus = useTranslations("leadStatus");
  const tAi = useTranslations("leads.ai");
  const tEdit = useTranslations("leads.edit");
  const tConfidence = useTranslations("confidence");
  const tProvince = useTranslations("province");
  const tService = useTranslations("service");
  const locale = useLocale();
  const base = leads.find((l) => l.id === selectedLeadId) ?? null;
  const [lead, setLead] = useState<Lead | null>(base);
  const [notes, setNotes] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [correoDraftId, setCorreoDraftId] = useState<string | null>(null);
  const [activity, setActivity] = useState<
    { at: string; type: string; message: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [teamLoaded, setTeamLoaded] = useState(false);
  const [analyzeEmpty, setAnalyzeEmpty] = useState(false);
  const [apiAnalysis, setApiAnalysis] = useState<unknown>(null);
  const doloresRef = useRef<HTMLElement | null>(null);
  const { canWriteLeads, canUseCorreo, isAdmin, isVisitor, userId, ready } =
    useSessionAccess();
  const router = useRouter();

  function copy(text: string, label: string) {
    void navigator.clipboard.writeText(text);
    toast.success(t("copied", { label }));
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/leads/${selectedLeadId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t("notFound"));
        if (cancelled) return;
        setLead(data.lead);
        setNotes(
          combineNotes(data.lead.notes, data.lead.notesOverflow),
        );
        setEmailSubject(data.lead.emailSubject ?? "");
        setEmailBody(data.lead.emailBody ?? "");
        setCorreoDraftId(null);
        setActivity(data.activity ?? []);
        setApiAnalysis(null);
        setAnalyzeEmpty(false);
        setAnalyzeError(null);
        upsertLead(data.lead);
      })
      .catch((e) => toast.error(e.message))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedLeadId, upsertLead, t]);

  useEffect(() => {
    if (!canUseCorreo || isVisitor) return;
    let cancelled = false;
    fetch(`/api/email/drafts?leadId=${encodeURIComponent(selectedLeadId)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          draft?: {
            id?: string;
            subject?: string | null;
            body_text?: string | null;
          } | null;
        };
        if (cancelled || !data.draft) return;
        setEmailSubject(data.draft.subject ?? "");
        setEmailBody(data.draft.body_text ?? "");
        setCorreoDraftId(data.draft.id ?? null);
      })
      .catch(() => {
        // Si falla, se mantienen las columnas heredadas del lead.
      });
    return () => {
      cancelled = true;
    };
  }, [selectedLeadId, canUseCorreo, isVisitor]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetch("/api/team")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { members?: TeamMember[] };
        if (!cancelled && Array.isArray(data.members)) setTeam(data.members);
      })
      .catch(() => {
        // Sin equipo visible el selector usa etiquetas neutras.
      })
      .finally(() => {
        if (!cancelled) setTeamLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  function responsibleFallbackLabel(id: string): string {
    const label = resolveResponsibleLabel({
      responsibleId: id,
      isAdmin,
      userId,
      team,
      teamLoaded,
      sessionReady: ready,
    });
    if (label.kind === "member") return label.text;
    if (label.kind === "you") return t("responsibleYou");
    if (label.kind === "other") return t("responsibleOther");
    if (label.kind === "loading") return t("responsibleLoading");
    return t("responsibleUnknown");
  }

  async function savePatch(patch: Partial<Lead>) {
    if (!lead || !canWriteLeads) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("saveError"));
      setLead(data.lead);
      upsertLead(data.lead);
      toast.success(t("saved"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  async function saveCorreoDraft() {
    if (!lead || !canWriteLeads) return;
    setSaving(true);
    try {
      const res = await fetch("/api/email/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          upsertByLead: true,
          mailbox: defaultMailbox(),
          to: pickLeadEmail(lead) ?? "",
          subject: emailSubject,
          bodyText: emailBody,
          leadId: lead.id,
          ...(correoDraftId ? { id: correoDraftId } : {}),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        draft?: { id?: string };
      };
      if (!res.ok) throw new Error(data.error || t("draftSaveError"));
      if (data.draft?.id) setCorreoDraftId(data.draft.id);
      toast.success(t("draftSaved"), {
        action: {
          label: t("openDrafts"),
          onClick: () => router.push("/correo/borradores"),
        },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("draftSaveError"));
    } finally {
      setSaving(false);
    }
  }

  async function detectPains(force = false) {
    if (!lead || analyzing || loading || !canWriteLeads) return;
    const previous = lead;
    setAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeEmpty(false);
    requestAnimationFrame(() => {
      doloresRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    try {
      const res = await fetch(`/api/leads/${previous.id}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const data = (await res.json()) as AnalyzeResponse;
      if (!res.ok) {
        const message = analyzeErrorMessage(data, tAi("genericError"));
        setAnalyzeError(message);
        setLead(previous);
        if (isGenericNetworkError(message)) {
          toast.error(tAi("genericError"));
        }
        return;
      }
      if (data.lead) {
        setLead(data.lead);
        upsertLead(data.lead);
      }
      setApiAnalysis(data.analysis ?? null);
      if (Array.isArray(data.activity)) {
        setActivity(data.activity);
      } else if (data.lead?.id) {
        void refreshActivity(data.lead.id);
      }
      const resolved = resolvePainAnalysis(
        data.analysis,
        data.lead?.aiAnalysis ?? previous.aiAnalysis,
      );
      if (data.empty || !resolved) {
        setAnalyzeEmpty(true);
        return;
      }
      setAnalyzeEmpty(false);
      if (data.notionUpdated) {
        toast.success(t("analysisSaved"));
      }
    } catch (e) {
      const message =
        e instanceof Error ? e.message : tAi("genericError");
      setAnalyzeError(message);
      setLead(previous);
      if (isGenericNetworkError(message)) {
        toast.error(tAi("genericError"));
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function refreshActivity(id: string) {
    try {
      const res = await fetch(`/api/leads/${id}`);
      const data = (await res.json()) as { activity?: typeof activity };
      if (res.ok && Array.isArray(data.activity)) {
        setActivity(data.activity);
      }
    } catch {
      // best-effort
    }
  }

  async function archive() {
    if (!lead || !canWriteLeads) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("archiveError"));
      removeLead(lead.id);
      setConfirmArchive(false);
      toast.success(t("archived"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("archiveError"));
    }
  }

  const mapsUrl = lead?.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lead.address)}`
    : null;

  const servicesLabel = lead?.services.length
    ? lead.services
        .map((s) => {
          try {
            return tService(s as "Fiscal" | "Laboral" | "Contable" | "Jurídico" | "Gestoría" | "Mercantil");
          } catch {
            return s;
          }
        })
        .join(", ")
    : null;

  const provinceLabel = lead?.province
    ? (() => {
        try {
          return tProvince(
            lead.province as "Valencia" | "Alicante" | "Castellón" | "Otra",
          );
        } catch {
          return lead.province;
        }
      })()
    : null;

  const confidenceLabel = lead?.confidence
    ? (() => {
        try {
          return tConfidence(lead.confidence as "Alta" | "Media" | "Baja");
        } catch {
          return lead.confidence;
        }
      })()
    : null;

  return (
    <>
      <aside className="flex h-full w-[420px] shrink-0 flex-col border-l border-border bg-(--panel)">
        <div className="flex h-12 items-center justify-between border-b border-border px-3">
          <span className="truncate text-sm font-semibold">
            {lead?.companyName ?? t("fallbackTitle")}
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSelectedLeadId(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {lead ? (
          <div className="flex shrink-0 flex-wrap gap-1 border-b border-(--border) px-3 py-2">
            {lead.website && (
              <Action href={lead.website} icon={ExternalLink} tip={t("website")} />
            )}
            {lead.linkedin && (
              <Action href={lead.linkedin} icon={Link2} tip={t("linkedin")} />
            )}
            {mapsUrl && (
              <Action href={mapsUrl} icon={MapPin} tip="Google Maps" />
            )}
            {lead.email && !isVisitor && (
              <Action href={`mailto:${lead.email}`} icon={Mail} tip={t("email")} />
            )}
            {lead.email && (
              <Button
                variant="outline"
                size="icon"
                title={t("copyEmail")}
                onClick={() => copy(lead.email!, t("email"))}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            )}
            {lead.phone && (
              <Button
                variant="outline"
                size="icon"
                title={t("copyPhone")}
                onClick={() => copy(lead.phone!, t("phone"))}
              >
                <Phone className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              title={t("favorite")}
              disabled={!canWriteLeads}
              onClick={() => savePatch({ favorite: !lead.favorite })}
            >
              <Star
                className={`h-3.5 w-3.5 ${lead.favorite ? "fill-amber-400 text-amber-400" : ""}`}
              />
            </Button>
            {canWriteLeads ? (
            <span className="flex gap-1">
              <Button
                variant="outline"
                size="sm"
                title={tEdit("trigger")}
                onClick={() => setEditOpen(true)}
              >
                <Pencil className="h-3.5 w-3.5" />
                {tEdit("trigger")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                title={t("detectHint")}
                disabled={analyzing || loading}
                onClick={() => void detectPains()}
              >
                {analyzing ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin" />
                ) : (
                  <ScanSearch className="h-[18px] w-[18px]" />
                )}
                {analyzing ? t("detecting") : t("detectPains")}
              </Button>
              <Button
                variant="outline"
                size="icon"
                title={t("archive")}
                onClick={() => setConfirmArchive(true)}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
              </Button>
            </span>
            ) : null}
          </div>
        ) : null}

        {loading && !lead ? (
          <div className="space-y-3 p-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-10 animate-pulse rounded bg-(--muted)"
              />
            ))}
          </div>
        ) : lead ? (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            <Section title={t("company")}>
              <Field label={t("name")} value={lead.companyName} />
              <Field label={t("website")} value={lead.website} />
              <Field label={t("address")} value={lead.address} />
              <Field
                label={t("city")}
                value={lead.cityCanonical ?? lead.city}
              />
              <Field label={t("province")} value={provinceLabel} />
              <Field label={t("postalCode")} value={lead.postalCode} />
              <Field label={t("employees")} value={lead.employees?.toString()} />
              <Field label={t("services")} value={servicesLabel} />
              <Field label={t("software")} value={lead.software} />
            </Section>

            <Section title={t("contact")}>
              <Field label={t("email")} value={lead.email} />
              <Field label={t("commercial")} value={lead.emailCommercial} />
              <Field label={t("managerEmail")} value={lead.emailManager} />
              <Field label={t("phone")} value={lead.phone} />
              <Field label={t("linkedin")} value={lead.linkedin} />
              <Field label={t("manager")} value={lead.manager} />
              <Field label={t("role")} value={lead.role} />
            </Section>

            <Section title={t("crm")}>
              <label className="block text-[11px] text-(--muted-fg)">
                {t("status")}
              </label>
              <select
                className={`mt-1 w-full rounded-md border border-(--border) bg-(--bg) px-2 py-1.5 text-sm ${statusColor(lead.status)}`}
                value={lead.status}
                disabled={saving || !canWriteLeads}
                onChange={(e) =>
                  savePatch({ status: e.target.value as LeadStatus })
                }
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {leadStatusLabel(tStatus, s)}
                  </option>
                ))}
              </select>
              <label className="block text-[11px] text-(--muted-fg)">
                {t("responsible")}
              </label>
              <select
                data-testid="lead-responsible"
                className="mt-1 w-full rounded-md border border-(--border) bg-(--bg) px-2 py-1.5 text-sm"
                value={lead.responsibleId ?? ""}
                disabled={saving || !canWriteLeads || !isAdmin}
                onChange={(e) =>
                  savePatch({ responsibleId: e.target.value || null })
                }
              >
                {isAdmin ? <option value="">{t("unassigned")}</option> : null}
                {isAdmin
                  ? team
                      .filter((m) => m.role === "Admin" || m.role === "Seller")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.email ?? t("responsibleUnknown")} ({m.role})
                        </option>
                      ))
                  : null}
                {lead.responsibleId &&
                !(
                  isAdmin
                    ? team.some(
                        (m) =>
                          m.id === lead.responsibleId &&
                          (m.role === "Admin" || m.role === "Seller"),
                      )
                    : lead.responsibleId === userId
                ) ? (
                  <option value={lead.responsibleId}>
                    {responsibleFallbackLabel(lead.responsibleId)}
                  </option>
                ) : null}
                {!isAdmin && userId ? (
                  <option value={userId}>{t("me")}</option>
                ) : null}
              </select>
              <Field label={t("score")} value={lead.score?.toString()} />
              <Field label={t("confidence")} value={confidenceLabel} />
              <Field label={t("source")} value={lead.source} />
              <Field
                label={t("created")}
                value={lead.createdAt?.slice(0, 10)}
              />
              <Field
                label={t("lastActivity")}
                value={lead.lastActivity?.slice(0, 10)}
              />
              <Field
                label={t("nextFollowup")}
                value={lead.nextFollowUp?.slice(0, 10)}
              />
            </Section>

            <AiAnalysisPanel
              sectionRef={doloresRef}
              analyzing={analyzing}
              error={analyzeError}
              empty={analyzeEmpty}
              analysis={resolvePainAnalysis(apiAnalysis, lead.aiAnalysis)}
              allowRetry={canWriteLeads}
              onRetry={() => void detectPains(true)}
            />

            <Section title={t("notes")}>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={5}
                readOnly={!canWriteLeads}
              />
              {notes.length >= OBSERVACIONES_SOFT_LIMIT && (
                <p className="mt-1 text-[11px] text-amber-400">
                  {t("notesLimit")}
                </p>
              )}
              {canWriteLeads ? (
                <Button
                  className="mt-2"
                  size="sm"
                  disabled={saving}
                  onClick={() => savePatch({ notes })}
                >
                  {t("saveNotes")}
                </Button>
              ) : null}
            </Section>

            <Section title={t("preparedEmail")}>
              <EmailEditor
                subject={emailSubject}
                body={emailBody}
                to={pickLeadEmail(lead)}
                onSubjectChange={setEmailSubject}
                onBodyChange={setEmailBody}
                saving={saving}
                readOnly={!canWriteLeads}
                onSave={() => void saveCorreoDraft()}
                onCopy={() =>
                  copy(`${emailSubject}\n\n${emailBody}`, t("email"))
                }
                onMarkPrepared={() =>
                  void savePatch({
                    emailSubject,
                    emailBody,
                    status: "Email preparado",
                  })
                }
              />
            </Section>

            {canUseCorreo && !isVisitor ? (
              <LeadEmailsSection leadId={lead.id} canUnlink={canUseCorreo} />
            ) : null}

            {!isVisitor ? <LeadEventsSection leadId={lead.id} /> : null}

            <Section title={t("activity")}>
              {activity.length === 0 ? (
                <p className="text-[12px] text-(--muted-fg)">
                  {t("noEvents")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {activity.map((a, i) => (
                    <li
                      key={`${a.at}-${i}`}
                      className="border-l-2 border-(--border) pl-2 text-[12px]"
                    >
                      <div className="text-[10px] text-(--muted-fg)">
                        {a.at
                          ? new Date(a.at).toLocaleString(locale)
                          : ""}{" "}
                        · {a.type}
                      </div>
                      <div>{a.message}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {!isVisitor ? <LeadHistorySection leadId={lead.id} /> : null}
          </div>
        ) : (
          <p className="p-4 text-(--muted-fg)">{t("notFound")}</p>
        )}
      </aside>

      <Dialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <DialogContent>
          <DialogTitle>{t("archiveTitle")}</DialogTitle>
          <DialogDescription>{t("archiveDescription")}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmArchive(false)}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={archive}>
              {t("archive")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {canWriteLeads && lead ? (
        <EditLeadDialog
          lead={lead}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={(updated) => {
            setLead(updated);
            upsertLead(updated);
          }}
        />
      ) : null}
    </>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-(--muted-fg)">
        {title}
      </h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div className="grid grid-cols-[100px_1fr] gap-2 text-[12.5px]">
      <span className="text-(--muted-fg)">{label}</span>
      <span className="break-words text-(--fg)">{value || "—"}</span>
    </div>
  );
}

function Action({
  href,
  icon: Icon,
  tip,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  tip: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={tip}
      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-gris-300 bg-transparent text-gris-500 transition-colors hover:bg-gris-100 hover:text-grafito dark:border-gris-600 dark:hover:bg-gris-800 dark:hover:text-gris-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rojo focus-visible:ring-offset-2"
    >
      <Icon className="h-3.5 w-3.5" />
    </a>
  );
}
