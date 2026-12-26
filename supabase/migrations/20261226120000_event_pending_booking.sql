-- Calendario fase 1: citas pendientes solicitadas desde la landing galladev.com.
--
-- IMPORTANTE: Ociel aplica este archivo manualmente en el SQL Editor de
-- Supabase. No se aplica desde el repo.
--
-- 'pending' = cita web a la espera de aprobación manual del Admin; nunca se
-- confirma sola. ALTER TYPE ... ADD VALUE no puede usarse en la misma
-- transacción que lo referencie, por eso este archivo no usa 'pending' en
-- ningún DEFAULT, CHECK ni índice.

ALTER TYPE public.event_status ADD VALUE IF NOT EXISTS 'pending' BEFORE 'scheduled';

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS booking_kind text NULL
    CHECK (booking_kind IS NULL OR booking_kind IN ('call', 'follow_up', 'other')),
  ADD COLUMN IF NOT EXISTS booking_format text NULL
    CHECK (booking_format IS NULL OR booking_format IN ('video', 'audio', 'other')),
  ADD COLUMN IF NOT EXISTS booking_notes text NULL
    CHECK (booking_notes IS NULL OR length(booking_notes) <= 250),
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'workspace'
    CHECK (source IN ('workspace', 'landing'));

-- Aviso menor del linter de Supabase: función con search_path fijo.
CREATE OR REPLACE FUNCTION public.events_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'events.created_by is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
