"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Ban,
  ChevronDown,
  Download,
  ExternalLink,
  Link2,
  Paperclip,
  Shield,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SenderAuthRow, SuspiciousBanner } from "./sender-auth-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { LinkLeadDialog } from "@/components/correo/link-lead-dialog";
import { BlockSenderDialog } from "@/components/correo/block-sender-dialog";
import { EmailLinks } from "@/components/correo/email-links";
import { ReplyForm } from "@/components/correo/reply-form";
import { cn } from "@/lib/utils";
import {
  formatAttachmentSize,
  isPreviewableContentType,
} from "@/lib/email/attachment-meta";
import { classifyAttachment } from "@/lib/email/attachment-safety";
import { emailHtmlSrcDoc } from "@/lib/email/email-srcdoc";
import { readJsonResponse } from "@/lib/http/read-json";
import type { ThreadStatePatch } from "@/lib/email/email-payload";
import { threadViewOf } from "@/lib/email/thread-state";
import { StateActionButtons } from "./thread-actions";
import type {
  EmailThread,
  EmailMessage,
  EmailAttachment,
  LeadLinkSource,
} from "./types";

type ThreadResponse = {
  thread?: {
    lead_id?: string | null;
    lead_link_source?: LeadLinkSource | null;
  };
  messages?: EmailMessage[];
  attachments?: EmailAttachment[];
};

/**
 * HTML ya saneado en servidor, dentro de un iframe sin scripts.
 * El sandbox vacío no concede allow-scripts ni allow-same-origin.
 */
export function EmailHtmlFrame({ html }: { html: string }) {
  const t = useTranslations("correo");
  return (
    <iframe
      title={t("emailContent")}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={emailHtmlSrcDoc(html)}
      className="mt-4 block h-[60dvh] w-full md:h-80 max-w-full rounded-md border border-gris-200 bg-white dark:border-gris-700"
    />
  );
}

function formatFullDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ThreadView({
  thread,
  onMarkRead,
  onLinkLead,
  onStateChange,
}: {
  thread: EmailThread;
  onMarkRead: (threadId: string) => void;
  onLinkLead: (threadId: string, leadId: string | null) => void;
  /** Leído/no leído, archivar, papelera, restaurar desde el hilo abierto. */
  onStateChange?: (patch: ThreadStatePatch) => void;
}) {
  const t = useTranslations("correo");
  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [headerOpen, setHeaderOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const isSpam = Boolean(thread.spam_at);
  const locked = isSpam && !revealed;
  const [linkSource, setLinkSource] = useState<LeadLinkSource | null>(
    thread.lead_link_source ?? null,
  );
  const markedRef = useRef(false);

  const fetchThread = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/email/threads/${thread.id}`);
      const data = await readJsonResponse<ThreadResponse>(
        res,
        t("loadThreadError"),
      );
      setLinkSource(data.thread?.lead_link_source ?? null);
      // Responder puede vincular el hilo solo (lead único por email).
      const serverLead = data.thread?.lead_id;
      if (serverLead !== undefined && serverLead !== thread.lead_id) {
        onLinkLead(thread.id, serverLead);
      }
      setMessages(data.messages ?? []);
      setAttachments(data.attachments ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("loadThreadError"));
    } finally {
      setLoading(false);
    }
  }, [thread.id, thread.lead_id, onLinkLead, t]);

  useEffect(() => {
    let cancelled = false;
    markedRef.current = false;
    async function load() {
      try {
        const res = await fetch(`/api/email/threads/${thread.id}`);
        const data = await readJsonResponse<ThreadResponse>(
          res,
          t("loadThreadError"),
        );
        if (cancelled) return;
        setLinkSource(data.thread?.lead_link_source ?? null);
        setMessages(data.messages ?? []);
        setAttachments(data.attachments ?? []);
      } catch (e) {
        if (!cancelled) {
          toast.error(e instanceof Error ? e.message : t("loadThreadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [thread.id, t]);

  useEffect(() => {
    if (!loading && !thread.is_read && !markedRef.current) {
      markedRef.current = true;
      void markAsRead(thread.id, onMarkRead, t("markReadError"));
    }
  }, [loading, thread.is_read, thread.id, onMarkRead, t]);

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      <div
        data-open={headerOpen}
        data-testid="thread-header"
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-gris-200 px-4 py-2 dark:border-gris-700 md:py-3 max-md:[&:not([data-open=true])>:not(:first-child)]:hidden max-md:[&:not([data-open=true])_p]:hidden"
      >
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex items-start gap-1">
            <h2 className="min-w-0 flex-1 break-words text-[15px] font-semibold text-grafito [overflow-wrap:anywhere] dark:text-gris-100 max-md:line-clamp-2">
              {thread.subject}
            </h2>
            <button
              type="button"
              className="-mr-1 shrink-0 rounded p-1 text-gris-500 md:hidden"
              aria-expanded={headerOpen}
              aria-label={t("threadDetails")}
              onClick={() => setHeaderOpen((v) => !v)}
              data-testid="thread-header-toggle"
            >
              <ChevronDown
                className={`h-4 w-4 transition-transform ${headerOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
          <p className="text-[12px] text-gris-500 [overflow-wrap:anywhere] dark:text-gris-400">
            {t("from", { sender: thread.from_name ?? thread.from_address })}
            {" · "}
            {t("to", { recipient: thread.mailbox_address || "hola@galladev.com" })}
            {thread.lead_id && (
              <span
                data-testid="linked-lead-badge"
                title={
                  linkSource === "auto" ? t("linkSourceHint") : undefined
                }
                className="ml-2 inline-flex items-center gap-1 rounded bg-rojo/10 px-1.5 text-[11px] text-rojo"
              >
                <Link2 className="h-3 w-3" /> {t("linkedLead")}
                {" · "}
                {linkSource === "auto"
                  ? t("linkSourceAuto")
                  : t("linkSourceManual")}
              </span>
            )}
          </p>
        </div>
        {onStateChange ? (
          <div
            role="toolbar"
            aria-label={t("actionsLabel")}
            className="flex shrink-0 items-center gap-0.5"
          >
            <StateActionButtons
              view={threadViewOf(thread)}
              isRead={thread.is_read}
              onAction={onStateChange}
            />
          </div>
        ) : null}
        {onStateChange ? (
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => setBlockOpen(true)}
          >
            <Ban className="mr-1 h-3.5 w-3.5" />
            {t("block.button")}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          onClick={() => setLinkOpen(true)}
        >
          <Link2 className="mr-1 h-3.5 w-3.5" />
          {thread.lead_id ? t("changeLead") : t("linkLead")}
        </Button>
      </div>

      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4">
        {isSpam ? (
          <div
            role="note"
            data-testid="spam-banner"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              {t("spamBanner")} {revealed ? null : t("spamRevealWarning")}
            </span>
            {revealed ? null : (
              <Button variant="secondary" size="sm" onClick={() => setRevealed(true)}>
                {t("spamReveal")}
              </Button>
            )}
          </div>
        ) : null}
        {!loading ? <SuspiciousBanner messages={messages} /> : null}
        {loading ? (
          <div className="space-y-4">
            <Skeleton variant="card" lines={4} />
            <Skeleton variant="card" lines={4} />
          </div>
        ) : messages.length === 0 ? (
          <p className="text-sm text-gris-500 dark:text-gris-400">
            {t("emptyThread")}
          </p>
        ) : (
          messages.map((msg) => (
            <MessageCard
              key={msg.id}
              message={msg}
              attachments={attachments.filter((a) => a.message_id === msg.id)}
              locked={locked}
            />
          ))
        )}
      </div>

      <ReplyForm
        key={thread.id}
        threadId={thread.id}
        mailbox={thread.mailbox_address}
        onSent={fetchThread}
      />

      <BlockSenderDialog
        key={blockOpen ? "block-open" : "block-closed"}
        open={blockOpen}
        onOpenChange={setBlockOpen}
        address={thread.from_address}
        onBlocked={() => onStateChange?.({ spam: true })}
      />

      <LinkLeadDialog
        key={linkOpen ? "open" : "closed"}
        open={linkOpen}
        onOpenChange={setLinkOpen}
        threadId={thread.id}
        currentLeadId={thread.lead_id}
        onLinked={(leadId) => {
          setLinkSource("manual");
          onLinkLead(thread.id, leadId);
        }}
      />
    </div>
  );
}

function MessageCard({
  message,
  attachments,
  locked,
}: {
  message: EmailMessage;
  attachments: EmailAttachment[];
  /** Spam sin revelar: enlaces y adjuntos desactivados. */
  locked: boolean;
}) {
  const t = useTranslations("correo");
  const locale = useLocale();
  const isOutbound = message.direction === "outbound";

  return (
    <div
      className={cn(
        "min-w-0 max-w-full overflow-hidden rounded-lg border p-3 md:p-4",
        isOutbound
          ? "border-rojo/20 bg-rojo/5 dark:border-rojo/30 dark:bg-rojo/10"
          : "border-gris-200 dark:border-gris-700 bg-blanco dark:bg-grafito",
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 text-[13px] font-medium text-grafito [overflow-wrap:anywhere] dark:text-gris-100">
            {message.from_name ?? message.from_address}
          </span>
          {isOutbound && (
            <span className="rounded bg-rojo/10 px-1.5 text-[10px] font-medium text-rojo">
              {t("sent")}
            </span>
          )}
          {message.send_status === "failed" && (
            <span className="rounded bg-error/10 px-1.5 text-[10px] font-medium text-error">
              {t("failed")}
            </span>
          )}
        </div>
        <span className="text-[11px] text-gris-500 dark:text-gris-400">
          {formatFullDate(message.received_at, locale)}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-start gap-x-2 gap-y-0.5 text-[11px] text-gris-500 [overflow-wrap:anywhere] dark:text-gris-400">
        <span>{t("to", { recipient: message.to_addresses.join(", ") })}</span>
        {message.cc_addresses.length > 0 && (
          <span className="ml-2">
            {t("cc", { recipients: message.cc_addresses.join(", ") })}
          </span>
        )}
        {isOutbound && (message.bcc_addresses?.length ?? 0) > 0 && (
          <span className="ml-2">
            {t("bcc", { recipients: (message.bcc_addresses ?? []).join(", ") })}
          </span>
        )}
      </div>

      {!isOutbound ? <SenderAuthRow message={message} /> : null}

      {message.body_html ? (
        <div className="relative">
          <div className="absolute -top-1 right-0 flex items-center gap-1 text-[10px] text-gris-400">
            <Shield className="h-3 w-3" />
            {t("sanitizedHtml")}
          </div>
          <EmailHtmlFrame html={message.body_html} />
        </div>
      ) : message.body_text ? (
        <pre className="max-w-full whitespace-pre-wrap break-words font-sans text-[13px] text-grafito [overflow-wrap:anywhere] dark:text-gris-200">
          {message.body_text}
        </pre>
      ) : (
        <p className="text-[13px] text-gris-400 italic">
          {t("noText")}
        </p>
      )}

      {!isOutbound && message.body_html ? (
        <EmailLinks
          html={message.body_html}
          senderAddress={message.from_address}
          disabled={locked}
        />
      ) : null}

      {attachments.length > 0 && (
        <div className="mt-3 border-t border-gris-200 dark:border-gris-700 pt-2">
          <p className="mb-1 text-[11px] font-medium text-gris-500 dark:text-gris-400">
            <Paperclip className="mr-1 inline h-3 w-3" />
            {t("attachmentCount", { count: attachments.length })}
          </p>
          <div className="flex flex-wrap gap-2">
            {attachments.map((att) => (
              <AttachmentButton key={att.id} attachment={att} locked={locked} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AttachmentButton({
  attachment,
  locked = false,
}: {
  attachment: EmailAttachment;
  locked?: boolean;
}) {
  const t = useTranslations("correo");
  const [confirming, setConfirming] = useState(false);
  const safety = classifyAttachment({
    filename: attachment.filename,
    contentType: attachment.content_type,
  });
  const previewable = isPreviewableContentType(attachment.content_type);
  const sizeLabel = formatAttachmentSize(attachment.size_bytes);
  const meta = [attachment.content_type, sizeLabel].filter(Boolean).join(" · ");
  // Proxy de mismo origen: una sola navegación (pestaña nueva o descarga).
  const href = `/api/email/attachments/${attachment.id}/file`;
  const chip =
    "inline-flex max-w-full items-center gap-1.5 rounded border border-gris-200 dark:border-gris-700 bg-gris-50 dark:bg-gris-800 px-2 py-1 text-left text-[11px] text-gris-700 dark:text-gris-200";

  if (safety.level === "blocked") {
    return (
      <span
        data-testid="attachment-blocked"
        title={t("attachmentSafety.blockedTitle")}
        className={cn(chip, "border-error/40 opacity-80")}
      >
        <Ban className="h-3 w-3 shrink-0 text-error" aria-hidden />
        <span className="min-w-0 truncate font-medium line-through">
          {attachment.filename}
        </span>
        <span className="shrink-0 text-error">
          {t("attachmentSafety.blocked")} ·{" "}
          {t(`attachmentSafety.blockedReason.${safety.reason}`)}
        </span>
      </span>
    );
  }

  if (locked) {
    return (
      <span
        data-testid="attachment-locked"
        title={t("attachmentSafety.disabledSpam")}
        className={cn(chip, "opacity-60")}
      >
        <Paperclip className="h-3 w-3 shrink-0 text-gris-500" aria-hidden />
        <span className="min-w-0 truncate font-medium">{attachment.filename}</span>
        <span className="shrink-0 text-gris-500">{t("attachmentSafety.disabledSpam")}</span>
      </span>
    );
  }

  if (safety.level === "archive" && !confirming) {
    return (
      <button
        type="button"
        title={meta}
        aria-label={t("attachmentDownload", { filename: attachment.filename })}
        onClick={() => setConfirming(true)}
        className={cn(chip, "hover:border-rojo/40 hover:bg-rojo/5")}
      >
        <Download className="h-3 w-3 shrink-0 text-gris-500" aria-hidden />
        <span className="min-w-0 truncate font-medium">{attachment.filename}</span>
        {sizeLabel ? <span className="shrink-0 text-gris-500">{sizeLabel}</span> : null}
      </button>
    );
  }

  return (
    <>
      {safety.level === "archive" ? (
        <div
          role="alertdialog"
          aria-label={t("attachmentSafety.archiveWarning")}
          className="flex w-full flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          <span className="min-w-0 flex-1">{t("attachmentSafety.archiveWarning")}</span>
          <button
            type="button"
            className="rounded border border-amber-400 px-2 py-0.5"
            onClick={() => setConfirming(false)}
          >
            {t("attachmentSafety.cancel")}
          </button>
        </div>
      ) : null}
      <a
        href={href}
        {...(previewable
          ? { target: "_blank", rel: "noopener noreferrer" }
          : { download: attachment.filename || true })}
        title={meta}
        aria-label={
          safety.level === "archive"
            ? t("attachmentSafety.archiveConfirm")
            : previewable
              ? t("attachmentOpen", { filename: attachment.filename })
              : t("attachmentDownload", { filename: attachment.filename })
        }
        onClick={() => setConfirming(false)}
        className={cn(
          chip,
          "hover:border-rojo/40 hover:bg-rojo/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rojo/40",
        )}
      >
        {previewable ? (
          <ExternalLink className="h-3 w-3 shrink-0 text-gris-500" aria-hidden />
        ) : (
          <Download className="h-3 w-3 shrink-0 text-gris-500" aria-hidden />
        )}
        <span className="min-w-0 truncate font-medium">
          {safety.level === "archive"
            ? t("attachmentSafety.archiveConfirm")
            : attachment.filename}
        </span>
        {safety.level !== "archive" && sizeLabel ? (
          <span className="shrink-0 text-gris-500 dark:text-gris-400">{sizeLabel}</span>
        ) : null}
      </a>
    </>
  );
}

async function markAsRead(
  threadId: string,
  onMarkRead: (id: string) => void,
  errorFallback: string,
): Promise<void> {
  try {
    const res = await fetch(`/api/email/threads/${threadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_read: true }),
    });
    await readJsonResponse(res, errorFallback);
    onMarkRead(threadId);
  } catch {
    // No es crítico; al recargar se volverá a intentar.
  }
}
