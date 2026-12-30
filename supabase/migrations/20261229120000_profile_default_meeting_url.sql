-- Enlace de videollamada por defecto de cada usuario (Admin/Seller).
--
-- IMPORTANTE: Ociel aplica este archivo manualmente en el SQL Editor de
-- Supabase antes de desplegar. No se aplica desde el repo.
--
-- Cada usuario guarda el suyo (sala de Whereby, Meet, Zoom... cualquier
-- proveedor). Se usa solo como valor inicial del diálogo de aprobar una cita
-- web; la cita guarda su enlace en events.meeting_url (ya existente).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS default_meeting_url text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_default_meeting_url_https'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_default_meeting_url_https
      CHECK (
        default_meeting_url IS NULL
        OR (
          length(default_meeting_url) <= 2000
          AND default_meeting_url ~ '^https://[^[:space:]]+$'
        )
      );
  END IF;
END $$;
