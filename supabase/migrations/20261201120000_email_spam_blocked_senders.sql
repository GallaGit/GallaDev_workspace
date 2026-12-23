-- Correo: Spam y remitentes bloqueados (GDW). Bloque 1 de protección del buzón.
--
-- IMPORTANTE: Ociel debe aplicar este archivo manualmente en el SQL Editor de
-- Supabase ANTES DE DESPLEGAR (BEFORE deploy). No se aplica desde el repo.
-- Hasta que se aplique: el webhook de entrada sigue funcionando (si falla la
-- lectura de bloqueos, el correo entra como normal), pero las carpetas,
-- acciones de Spam y bloqueos de la UI darán error.
--
-- 1. email_threads.spam_at: NULL = fuera de Spam; con fecha = carpeta Spam.
--    Los hilos en Spam no salen en Recibidos/Archivados/Enviados y no cuentan
--    en los no leídos (lo aplica el código).
-- 2. email_blocked_senders: reglas de bloqueo por dirección exacta o dominio.
--    Un correo bloqueado NO se descarta: se guarda en Spam.
--    RLS como el resto de tablas de Correo: Admin y Seller (current_app_role()),
--    FORCE ROW LEVEL SECURITY; el webhook usa service_role (BYPASSRLS).
-- 3. purge_expired_spam_threads: borra hilos en Spam con más de 30 días
--    (SPAM_RETENTION_DAYS en src/lib/email/thread-state.ts). La invoca el cron
--    diario /api/cron/retention (dry-run salvo RETENTION_ENABLED=true).
--
-- No edita migraciones anteriores.

-- 1. Spam --------------------------------------------------------------
ALTER TABLE public.email_threads
  ADD COLUMN IF NOT EXISTS spam_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_email_threads_view_spam
  ON public.email_threads (last_message_at DESC)
  WHERE spam_at IS NOT NULL AND trashed_at IS NULL;

-- 2. Remitentes bloqueados ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_blocked_senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('address', 'domain')),
  value text NOT NULL CHECK (value = lower(value) AND length(value) BETWEEN 3 AND 254),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, value)
);

ALTER TABLE public.email_blocked_senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_blocked_senders FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_blocked_senders FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.email_blocked_senders TO authenticated;
GRANT ALL ON public.email_blocked_senders TO service_role;

DROP POLICY IF EXISTS "email_blocked_senders_mailbox_select" ON public.email_blocked_senders;
CREATE POLICY "email_blocked_senders_mailbox_select"
  ON public.email_blocked_senders
  FOR SELECT
  TO authenticated
  USING (public.current_app_role() IN ('Admin', 'Seller'));

DROP POLICY IF EXISTS "email_blocked_senders_mailbox_insert" ON public.email_blocked_senders;
CREATE POLICY "email_blocked_senders_mailbox_insert"
  ON public.email_blocked_senders
  FOR INSERT
  TO authenticated
  WITH CHECK (public.current_app_role() IN ('Admin', 'Seller'));

DROP POLICY IF EXISTS "email_blocked_senders_mailbox_delete" ON public.email_blocked_senders;
CREATE POLICY "email_blocked_senders_mailbox_delete"
  ON public.email_blocked_senders
  FOR DELETE
  TO authenticated
  USING (public.current_app_role() IN ('Admin', 'Seller'));

-- 3. Purga de Spam (30 días) -------------------------------------------
-- Con dry_run true o NULL solo cuenta. Con false borra; mensajes, adjuntos y
-- borradores del hilo caen por FK ON DELETE CASCADE. Devuelve recuentos y
-- rutas opacas de Storage (sin PII), como purge_expired_personal_data.
CREATE OR REPLACE FUNCTION public.purge_expired_spam_threads(dry_run boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dry_run boolean := COALESCE(dry_run, true);
  v_ids uuid[];
  v_messages integer := 0;
  v_attachments integer := 0;
  v_paths jsonb := '[]'::jsonb;
BEGIN
  SELECT COALESCE(array_agg(t.id), ARRAY[]::uuid[])
  INTO v_ids
  FROM public.email_threads t
  WHERE t.spam_at IS NOT NULL
    AND t.spam_at < now() - interval '30 days';

  SELECT count(*) INTO v_messages
  FROM public.email_messages m
  WHERE m.thread_id = ANY (v_ids);

  SELECT count(*) INTO v_attachments
  FROM public.email_attachments a
  JOIN public.email_messages m ON m.id = a.message_id
  WHERE m.thread_id = ANY (v_ids);

  SELECT COALESCE(
    jsonb_agg(a.storage_path ORDER BY a.storage_path)
      FILTER (WHERE a.storage_path IS NOT NULL),
    '[]'::jsonb
  )
  INTO v_paths
  FROM public.email_attachments a
  JOIN public.email_messages m ON m.id = a.message_id
  WHERE m.thread_id = ANY (v_ids);

  RAISE LOG 'purge_expired_spam_threads dry_run=% threads=%',
    v_dry_run, COALESCE(array_length(v_ids, 1), 0);

  IF NOT v_dry_run THEN
    DELETE FROM public.email_threads t WHERE t.id = ANY (v_ids);
  END IF;

  RETURN jsonb_build_object(
    'dry_run', v_dry_run,
    'spam_threads', COALESCE(array_length(v_ids, 1), 0),
    'spam_messages', v_messages,
    'spam_attachments', v_attachments,
    'storage_paths', v_paths
  );
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_spam_threads(boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_spam_threads(boolean)
  TO service_role;
