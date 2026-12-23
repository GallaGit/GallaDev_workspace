import "server-only";

import { getApiSession } from "@/lib/api-auth";
import type { ThreadPatch } from "@/lib/email/email-payload";
import { AUDIT_SYSTEM_ACTOR, logAudit } from "./log-audit";

const SUBJECT_MAX = 80;

/** Asunto truncado: único texto del correo que se guarda. */
export function auditSubject(subject: string | null | undefined): string | null {
  const s = (subject ?? "").trim();
  return s ? s.slice(0, SUBJECT_MAX) : null;
}

export async function logEmailReceived(input: {
  threadId: string;
  messageId: string;
  subject?: string | null;
  attachmentCount?: number;
}): Promise<void> {
  await logAudit({
    actor: AUDIT_SYSTEM_ACTOR,
    action: "email.received",
    entity: "email_thread",
    entityId: input.threadId,
    diff: {
      fields: [],
      meta: {
        messageId: input.messageId,
        subject: auditSubject(input.subject),
        attachments: input.attachmentCount ?? 0,
      },
    },
  });
}

export async function logEmailReplied(input: {
  threadId: string;
  messageId?: string | null;
  leadId?: string | null;
  attachmentCount: number;
}): Promise<void> {
  const actor = await getApiSession();
  if (!actor) return;
  await logAudit({
    actor,
    action: "email.replied",
    entity: "email_thread",
    entityId: input.threadId,
    leadId: input.leadId,
    diff: {
      fields: [],
      meta: { messageId: input.messageId ?? null, attachments: input.attachmentCount },
    },
  });
}

/** Registra enlace a lead y archivado/papelera de hilos (uno por hilo). */
export async function logEmailThreadChange(
  threadIds: readonly string[],
  patch: ThreadPatch,
  leadId?: string | null,
): Promise<void> {
  const linked = patch.lead_id !== undefined;
  const stateChange =
    patch.archived !== undefined ||
    patch.trashed !== undefined ||
    patch.spam !== undefined;
  if (!linked && !stateChange) return;
  const actor = await getApiSession();
  if (!actor) return;

  for (const threadId of threadIds) {
    if (linked) {
      await logAudit({
        actor,
        action: "email.linked",
        entity: "email_thread",
        entityId: threadId,
        leadId: patch.lead_id ?? leadId,
        diff: { fields: ["lead_id"], meta: { linked: patch.lead_id != null } },
      });
    }
    if (stateChange) {
      const state =
        patch.spam !== undefined
          ? patch.spam ? "spam" : "not_spam"
          : patch.trashed !== undefined
            ? patch.trashed ? "trashed" : "restored"
            : patch.archived ? "archived" : "unarchived";
      await logAudit({
        actor,
        action: "email.archived",
        entity: "email_thread",
        entityId: threadId,
        leadId,
        diff: {
          fields: [
            patch.spam !== undefined
              ? "spam"
              : patch.trashed !== undefined
                ? "trashed"
                : "archived",
          ],
          meta: { state },
        },
      });
    }
  }
}

export async function logLeadMerged(input: {
  keepId: string;
  mergedIds: string[];
  filledKeys: readonly string[];
}): Promise<void> {
  const actor = await getApiSession();
  if (!actor) return;
  await logAudit({
    actor,
    action: "lead.merged",
    entity: "lead",
    entityId: input.keepId,
    diff: {
      fields: [...input.filledKeys].sort(),
      meta: { mergedIds: input.mergedIds },
    },
  });
}

export async function logLeadAiAnalyzed(input: {
  leadId: string;
  model: string;
  success: boolean;
}): Promise<void> {
  const actor = await getApiSession();
  if (!actor) return;
  await logAudit({
    actor,
    action: "lead.ai_analyzed",
    entity: "lead",
    entityId: input.leadId,
    diff: { fields: [], meta: { model: input.model.slice(0, 80), success: input.success } },
  });
}

type AssistantActor = { id: string; email: string | null; role: "Admin" | "Seller" | "Viewer" };

/** Nunca recibe ni guarda prompts, consultas ni respuestas: solo contadores y códigos. */
export async function logAssistantQueried(
  actor: AssistantActor,
  meta: { model: string; success: boolean; toolCount: number; latencyMs: number },
): Promise<void> {
  await logAudit({
    actor,
    action: "assistant.queried",
    entity: "assistant",
    entityId: actor.id,
    diff: {
      fields: [],
      meta: {
        model: meta.model.slice(0, 80),
        success: meta.success,
        toolCount: meta.toolCount,
        latencyMs: Math.round(meta.latencyMs),
      },
    },
  });
}

export async function logAssistantToolCalled(
  actor: AssistantActor,
  meta: {
    tool: string;
    success: boolean;
    latencyMs: number;
    rowCount: number;
    leadId?: string | null;
  },
): Promise<void> {
  await logAudit({
    actor,
    action: "assistant.tool_called",
    entity: "assistant",
    entityId: actor.id,
    leadId: meta.leadId,
    diff: {
      fields: [],
      meta: {
        tool: meta.tool.slice(0, 40),
        success: meta.success,
        latencyMs: Math.round(meta.latencyMs),
        rowCount: meta.rowCount,
      },
    },
  });
}

export async function logAssistantBlocked(
  actor: AssistantActor,
  reason: string,
): Promise<void> {
  await logAudit({
    actor,
    action: "assistant.blocked",
    entity: "assistant",
    entityId: actor.id,
    diff: { fields: [], meta: { reason: reason.slice(0, 40) } },
  });
}
