import type { RetentionClient } from "./retention";

/**
 * Purga de Spam (30 días). La función SQL `purge_expired_spam_threads`
 * (supabase/migrations/*_email_spam_blocked_senders.sql) borra los hilos
 * caducados y devuelve recuentos y rutas opacas de Storage; aquí se invoca el
 * RPC y se limpian los ficheros. Lo llama el cron diario de retención.
 */

export type SpamPurgeResult = {
  dry_run: boolean;
  spam_threads: number;
  spam_messages: number;
  spam_attachments: number;
  storage_paths: string[];
};

const STORAGE_CHUNK_SIZE = 100;

export function parseSpamPurgeResult(data: unknown): SpamPurgeResult {
  if (typeof data !== "object" || data === null) {
    throw new Error("invalid_spam_purge_result");
  }
  const raw = data as Record<string, unknown>;
  if (typeof raw.dry_run !== "boolean") throw new Error("invalid_spam_purge_result");
  for (const key of ["spam_threads", "spam_messages", "spam_attachments"] as const) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
      throw new Error("invalid_spam_purge_result");
    }
  }
  const paths = raw.storage_paths;
  if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string")) {
    throw new Error("invalid_spam_purge_result");
  }
  return {
    dry_run: raw.dry_run,
    spam_threads: raw.spam_threads as number,
    spam_messages: raw.spam_messages as number,
    spam_attachments: raw.spam_attachments as number,
    storage_paths: paths as string[],
  };
}

export async function runSpamPurge(
  client: RetentionClient,
  opts: { dryRun: boolean; bucket?: string },
): Promise<SpamPurgeResult & { storage_removed: number }> {
  const { data, error } = await client.rpc("purge_expired_spam_threads", {
    dry_run: opts.dryRun,
  });
  if (error) throw new Error(error.message);
  const parsed = parseSpamPurgeResult(data);

  let storageRemoved = 0;
  if (!opts.dryRun && opts.bucket && parsed.storage_paths.length > 0 && client.storage) {
    for (let i = 0; i < parsed.storage_paths.length; i += STORAGE_CHUNK_SIZE) {
      const chunk = parsed.storage_paths.slice(i, i + STORAGE_CHUNK_SIZE);
      const { error: removeError } = await client.storage
        .from(opts.bucket)
        .remove(chunk);
      if (removeError) throw new Error("storage_remove_failed");
      storageRemoved += chunk.length;
    }
  }
  return { ...parsed, storage_removed: storageRemoved };
}
