import type { ThreadPatch, ThreadStatePatch } from "./email-payload";

/**
 * Estado de bandeja de un hilo (Recibidos / Enviados / Archivados / Papelera)
 * y leído/no leído. Lógica pura: la usan las rutas PATCH y la UI.
 *
 * - Recibidos: archived_at IS NULL y trashed_at IS NULL.
 * - Enviados: tiene al menos un mensaje outbound y no está en Papelera
 *   (puede coincidir con Recibidos o Archivados; no es excluyente).
 * - Archivados: archived_at con fecha y trashed_at IS NULL.
 * - Papelera: trashed_at con fecha (purga a los 30 días).
 * - Spam: spam_at con fecha y trashed_at IS NULL (purga a los 30 días). No
 *   cuenta en los contadores de no leídos.
 */

export const THREAD_VIEWS = ["inbox", "sent", "archived", "trash", "spam"] as const;
export type ThreadView = (typeof THREAD_VIEWS)[number];

/** Días en Papelera antes de que una purga futura pueda borrar el hilo. */
export const TRASH_RETENTION_DAYS = 30;

/** Días en Spam antes de que la purga diaria borre el hilo. */
export const SPAM_RETENTION_DAYS = 30;

/** Fecha límite: el spam anterior a ella ya está caducado (no se lista). */
export function spamCutoffIso(now: Date = new Date()): string {
  return new Date(now.getTime() - SPAM_RETENTION_DAYS * 86_400_000).toISOString();
}

export function parseThreadView(raw: string | null | undefined): ThreadView {
  const value = (raw ?? "").trim().toLowerCase();
  return (THREAD_VIEWS as readonly string[]).includes(value)
    ? (value as ThreadView)
    : "inbox";
}

export type ThreadStateRow = {
  is_read: boolean;
  archived_at?: string | null;
  trashed_at?: string | null;
  spam_at?: string | null;
};

export function threadViewOf(thread: ThreadStateRow): ThreadView {
  if (thread.trashed_at) return "trash";
  if (thread.spam_at) return "spam";
  if (thread.archived_at) return "archived";
  return "inbox";
}

/**
 * Si el hilo debe seguir visible en la vista tras un PATCH optimista.
 * En Enviados se queda al archivar/desarchivar; sale al pasarlo a Papelera.
 */
export function threadStaysInView(
  thread: ThreadStateRow,
  view: ThreadView,
): boolean {
  if (view === "sent") return !thread.trashed_at && !thread.spam_at;
  return threadViewOf(thread) === view;
}

export type ThreadDbPatch = {
  is_read?: boolean;
  lead_id?: string | null;
  lead_link_source?: "manual" | "auto" | null;
  archived_at?: string | null;
  trashed_at?: string | null;
  spam_at?: string | null;
};

/**
 * Traduce el PATCH de la API a columnas.
 * - `archived: true` archiva y, si no se indica `trashed`, saca de Papelera.
 * - `archived: false` vuelve a Recibidos y, si no se indica `trashed`,
 *   también sale de Papelera.
 * - `lead_id` (UUID o null) marca `lead_link_source = 'manual'`.
 * - `trashed: true|false` manda sobre la Papelera; al restaurar, el hilo
 *   vuelve donde estaba (Recibidos o Archivados).
 */
export function threadDbPatch(
  patch: ThreadPatch | ThreadStatePatch,
  now: Date = new Date(),
): ThreadDbPatch {
  const stamp = now.toISOString();
  const db: ThreadDbPatch = {};
  if (patch.is_read !== undefined) db.is_read = patch.is_read;
  if ("lead_id" in patch && patch.lead_id !== undefined) {
    db.lead_id = patch.lead_id;
    // Vincular o desvincular desde la UI es una decisión manual: el
    // auto-vinculado no la sobrescribe ni re-vincula un hilo desvinculado.
    db.lead_link_source = "manual";
  }
  if (patch.archived !== undefined) {
    db.archived_at = patch.archived ? stamp : null;
    if (patch.trashed === undefined) db.trashed_at = null;
  }
  if (patch.trashed !== undefined) {
    db.trashed_at = patch.trashed ? stamp : null;
  }
  if (patch.spam !== undefined) {
    db.spam_at = patch.spam ? stamp : null;
    if (patch.spam && patch.trashed === undefined) db.trashed_at = null;
  }
  return db;
}

/** Aplica el PATCH en memoria (UI optimista), con la misma regla que la BD. */
export function applyThreadPatch<T extends ThreadStateRow>(
  thread: T,
  patch: ThreadStatePatch,
  now: Date = new Date(),
): T {
  const db = threadDbPatch(patch, now);
  return { ...thread, ...db };
}

export type UnreadCounts = Record<ThreadView, number>;

export const EMPTY_UNREAD_COUNTS: UnreadCounts = {
  inbox: 0,
  sent: 0,
  archived: 0,
  trash: 0,
  spam: 0,
};

/** Texto del contador: vacío si 0, «99+» por encima de 99. */
export function formatUnreadBadge(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

/** Evento de ventana para refrescar el contador de la barra lateral. */
export const UNREAD_CHANGED_EVENT = "correo:unread-changed";

/**
 * Fecha corta tipo Gmail: hora si es hoy, «Ayer», día de la semana si es
 * de los últimos 7 días, día y mes este año, fecha corta si es de otro año.
 */
export function formatThreadDate(
  iso: string,
  locale: string,
  labels: { yesterday: string },
  now: Date = new Date(),
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(date)) / 86_400_000);

  if (diffDays <= 0) {
    return date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return labels.yesterday;
  if (diffDays < 7) {
    return date.toLocaleDateString(locale, { weekday: "short" });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
}

/** Toast tras una acción de bandeja; null si no hace falta (leído/no leído). */
export function stateToastKey(
  patch: ThreadStatePatch,
):
  | "archivedToast"
  | "trashedToast"
  | "restoredToast"
  | "inboxToast"
  | "spamToast"
  | "notSpamToast"
  | null {
  if (patch.spam === true) return "spamToast";
  if (patch.spam === false) return "notSpamToast";
  if (patch.trashed === true) return "trashedToast";
  if (patch.trashed === false) return "restoredToast";
  if (patch.archived === true) return "archivedToast";
  if (patch.archived === false) return "inboxToast";
  return null;
}
