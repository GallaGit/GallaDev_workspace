-- Ciclo de comunicación de citas: idioma de la reserva y control del recordatorio.
--
-- IMPORTANTE: Ociel aplica este archivo manualmente en el SQL Editor de
-- Supabase antes de desplegar. No se aplica desde el repo.
--
-- locale: idioma ('es' | 'en') de los correos al cliente; las citas previas
--   quedan en 'es'.
-- reminder_sent_at: instante en que se reclamó/envió el recordatorio de ~24 h.
--   NULL = pendiente. Se reclama con un UPDATE condicional (idempotente) y se
--   pone a NULL al reprogramar la cita.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es',
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_locale_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_locale_check CHECK (locale IN ('es', 'en'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS events_reminder_due_idx
  ON public.events (starts_at)
  WHERE status = 'scheduled' AND reminder_sent_at IS NULL;
