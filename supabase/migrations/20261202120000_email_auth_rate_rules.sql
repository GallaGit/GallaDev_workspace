-- Correo: autenticación del remitente y reglas de usuario (GDW). Bloque 2 de
-- protección del buzón.
--
-- IMPORTANTE: Ociel debe aplicar este archivo manualmente en el SQL Editor de
-- Supabase ANTES DE DESPLEGAR (BEFORE deploy), después de
-- 20261201120000_email_spam_blocked_senders.sql. No se aplica desde el repo.
-- Hasta que se aplique: el webhook de entrada sigue funcionando (si faltan las
-- columnas de autenticación reintenta sin ellas; si falta la tabla de reglas,
-- el correo entra como normal), pero la vista del hilo y la pantalla de reglas
-- darán error.
--
-- 1. email_messages.auth_results (jsonb): {spf, dkim, dmarc, return_path} con
--    pass | fail | neutral | unknown, calculado por Resend al recibir.
--    email_messages.reply_to_addresses: direcciones de Reply-To (minúsculas).
-- 2. email_filter_rules: «si remitente / dominio / asunto contiene X → Spam o
--    Papelera». RLS como email_blocked_senders: Admin y Seller
--    (current_app_role()), FORCE ROW LEVEL SECURITY; el webhook usa service_role
--    (BYPASSRLS).
-- 3. Índices para el límite por remitente del webhook (mensajes entrantes por
--    dirección en una ventana de tiempo).
--
-- No edita migraciones anteriores.

-- 1. Autenticación del remitente ---------------------------------------
ALTER TABLE public.email_messages
  ADD COLUMN IF NOT EXISTS auth_results jsonb,
  ADD COLUMN IF NOT EXISTS reply_to_addresses text[] NOT NULL DEFAULT '{}';

-- 2. Reglas de usuario --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_filter_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  field text NOT NULL CHECK (field IN ('sender', 'domain', 'subject')),
  value text NOT NULL CHECK (value = lower(value) AND length(value) BETWEEN 3 AND 200),
  action text NOT NULL CHECK (action IN ('spam', 'trash')),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (field, value)
);

ALTER TABLE public.email_filter_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_filter_rules FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_filter_rules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_filter_rules TO authenticated;
GRANT ALL ON public.email_filter_rules TO service_role;

DROP POLICY IF EXISTS "email_filter_rules_mailbox_select" ON public.email_filter_rules;
CREATE POLICY "email_filter_rules_mailbox_select"
  ON public.email_filter_rules
  FOR SELECT
  TO authenticated
  USING (public.current_app_role() IN ('Admin', 'Seller'));

DROP POLICY IF EXISTS "email_filter_rules_mailbox_insert" ON public.email_filter_rules;
CREATE POLICY "email_filter_rules_mailbox_insert"
  ON public.email_filter_rules
  FOR INSERT
  TO authenticated
  WITH CHECK (public.current_app_role() IN ('Admin', 'Seller'));

DROP POLICY IF EXISTS "email_filter_rules_mailbox_update" ON public.email_filter_rules;
CREATE POLICY "email_filter_rules_mailbox_update"
  ON public.email_filter_rules
  FOR UPDATE
  TO authenticated
  USING (public.current_app_role() IN ('Admin', 'Seller'))
  WITH CHECK (public.current_app_role() IN ('Admin', 'Seller'));

DROP POLICY IF EXISTS "email_filter_rules_mailbox_delete" ON public.email_filter_rules;
CREATE POLICY "email_filter_rules_mailbox_delete"
  ON public.email_filter_rules
  FOR DELETE
  TO authenticated
  USING (public.current_app_role() IN ('Admin', 'Seller'));

-- 3. Límite por remitente ----------------------------------------------
CREATE INDEX IF NOT EXISTS idx_email_messages_inbound_sender_time
  ON public.email_messages (from_address, received_at DESC)
  WHERE direction = 'inbound';
CREATE INDEX IF NOT EXISTS idx_email_messages_inbound_time
  ON public.email_messages (received_at DESC)
  WHERE direction = 'inbound';
