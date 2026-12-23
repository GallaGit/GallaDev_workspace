-- Correo: aprender de las marcas de spam (GDW). Distingue los bloqueos
-- manuales de los aprendidos.
--
-- IMPORTANTE: Ociel debe aplicar este archivo manualmente en el SQL Editor de
-- Supabase ANTES DE DESPLEGAR (BEFORE deploy), después de
-- 20261201120000_email_spam_blocked_senders.sql. No se aplica desde el repo.
-- Hasta que se aplique, marcar spam sigue funcionando (el aprendizaje falla en
-- silencio) pero Ajustes → Remitentes bloqueados no podrá leer la columna.
--
-- email_blocked_senders.source: 'manual' (por defecto, lo que ya existe) o
-- 'learned' (creado al marcar un hilo como spam). Las políticas RLS existentes
-- (Admin y Seller) ya cubren insertar y borrar ambas.
--
-- No edita migraciones anteriores.

ALTER TABLE public.email_blocked_senders
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';

ALTER TABLE public.email_blocked_senders
  DROP CONSTRAINT IF EXISTS email_blocked_senders_source_check;
ALTER TABLE public.email_blocked_senders
  ADD CONSTRAINT email_blocked_senders_source_check
  CHECK (source IN ('manual', 'learned'));
