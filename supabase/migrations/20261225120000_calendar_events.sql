-- Calendario C1: tablas events y event_attendees con RLS y triggers.
--
-- IMPORTANTE: Ociel aplica este archivo manualmente en el SQL Editor de
-- Supabase. No se aplica desde el repo. Spec: docs/02-roadmap-delivery/calendar.es.md
--
-- Acceso (secciones 3 y 5 de la spec; decisiones Q10, Q7, D2, D5):
--   Admin: todo.
--   Seller: eventos de leads con responsable = auth.uid(); no ve los de otros
--           Sellers. Reuniones sin lead: las que creó o a las que asiste.
--   Viewer: lee eventos con lead; no escribe; no ve reuniones sin lead.
--   Dev (propuesto, aún no existe en app_role): sin policy, sin acceso (D5).
--           Las policies listan roles de forma positiva y nunca nombran Dev,
--           así que esta migración funciona antes y después de crear ese rol.
-- Escrituras de la app: rutas API (C2) con validación de rol; esto es defensa
-- en profundidad.

DO $$ BEGIN
  CREATE TYPE public.event_type AS ENUM ('call', 'meeting', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.event_status AS ENUM ('scheduled', 'done', 'canceled', 'no_show');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id       uuid NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  type          public.event_type NOT NULL DEFAULT 'call',
  status        public.event_status NOT NULL DEFAULT 'scheduled',
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  timezone      text NOT NULL DEFAULT 'Europe/Madrid',
  meeting_url   text NULL CHECK (meeting_url IS NULL OR (meeting_url ~ '^https://' AND length(meeting_url) <= 2000)),
  outcome_note  text NULL CHECK (outcome_note IS NULL OR length(outcome_note) <= 5000),
  created_by    uuid NOT NULL REFERENCES auth.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at >= starts_at)
);

CREATE INDEX IF NOT EXISTS idx_events_lead_id ON public.events (lead_id);
CREATE INDEX IF NOT EXISTS idx_events_starts_at ON public.events (starts_at);
CREATE INDEX IF NOT EXISTS idx_events_created_by ON public.events (created_by);

CREATE TABLE IF NOT EXISTS public.event_attendees (
  event_id    uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_event_attendees_user_id ON public.event_attendees (user_id);

DROP TRIGGER IF EXISTS trg_events_updated_at ON public.events;
CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Helpers de acceso (SECURITY DEFINER: evitan recursión de RLS entre events
-- y event_attendees). Dependen solo de auth.uid(). Sin STABLE a propósito:
-- así ven filas escritas en la misma sentencia (INSERT ... RETURNING).

CREATE OR REPLACE FUNCTION public.is_event_attendee(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.event_attendees a
    WHERE a.event_id = p_event_id AND a.user_id = auth.uid()
  )
$$;

REVOKE ALL ON FUNCTION public.is_event_attendee(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_event_attendee(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_event(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND (
        public.current_app_role() = 'Admin'
        OR (
          e.lead_id IS NOT NULL
          AND (
            public.current_app_role() = 'Viewer'
            OR (
              public.current_app_role() = 'Seller'
              AND EXISTS (
                SELECT 1 FROM public.leads l
                WHERE l.id = e.lead_id AND l.responsable = auth.uid()
              )
            )
          )
        )
        OR (
          e.lead_id IS NULL
          AND public.current_app_role() = 'Seller'
          AND (
            e.created_by = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.event_attendees a
              WHERE a.event_id = e.id AND a.user_id = auth.uid()
            )
          )
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.can_write_event(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND (
        public.current_app_role() = 'Admin'
        OR (
          public.current_app_role() = 'Seller'
          AND (
            (
              e.lead_id IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM public.leads l
                WHERE l.id = e.lead_id AND l.responsable = auth.uid()
              )
            )
            OR (e.lead_id IS NULL AND e.created_by = auth.uid())
          )
        )
      )
  )
$$;

REVOKE ALL ON FUNCTION public.can_read_event(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_write_event(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_event(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_event(uuid) TO authenticated;

-- Triggers --------------------------------------------------------------

-- created_by es inmutable.
CREATE OR REPLACE FUNCTION public.events_guard_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'events.created_by is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_events_guard_update ON public.events;
CREATE TRIGGER trg_events_guard_update
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.events_guard_update();

-- Un asistente es Admin o Seller. Si el evento tiene lead, además debe ser
-- Admin o el Seller responsable de ese lead. Nunca Viewer ni Dev.
CREATE OR REPLACE FUNCTION public.event_attendee_is_valid(p_user_id uuid, p_lead_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND (
        p.role = 'Admin'
        OR (
          p.role = 'Seller'
          AND (
            p_lead_id IS NULL
            OR EXISTS (
              SELECT 1 FROM public.leads l
              WHERE l.id = p_lead_id AND l.responsable = p_user_id
            )
          )
        )
      )
  )
$$;

REVOKE ALL ON FUNCTION public.event_attendee_is_valid(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.event_attendees_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lead_id uuid;
BEGIN
  SELECT lead_id INTO v_lead_id FROM public.events WHERE id = NEW.event_id;
  IF NOT public.event_attendee_is_valid(NEW.user_id, v_lead_id) THEN
    RAISE EXCEPTION 'event attendee must be an Admin or Seller with access to the event lead'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.event_attendees_validate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_event_attendees_validate ON public.event_attendees;
CREATE TRIGGER trg_event_attendees_validate
  BEFORE INSERT OR UPDATE ON public.event_attendees
  FOR EACH ROW EXECUTE FUNCTION public.event_attendees_validate();

-- Si cambia el lead de un evento, los asistentes existentes se revalidan.
CREATE OR REPLACE FUNCTION public.events_revalidate_attendees()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.event_attendees a
    WHERE a.event_id = NEW.id
      AND NOT public.event_attendee_is_valid(a.user_id, NEW.lead_id)
  ) THEN
    RAISE EXCEPTION 'event attendees must have access to the event lead'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.events_revalidate_attendees() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_events_revalidate_attendees ON public.events;
CREATE TRIGGER trg_events_revalidate_attendees
  AFTER UPDATE OF lead_id ON public.events
  FOR EACH ROW
  WHEN (OLD.lead_id IS DISTINCT FROM NEW.lead_id)
  EXECUTE FUNCTION public.events_revalidate_attendees();

-- RLS -------------------------------------------------------------------

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.event_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_attendees FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.events, public.event_attendees FROM anon;
REVOKE ALL ON public.events, public.event_attendees FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.events TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.event_attendees TO authenticated;
GRANT ALL ON public.events, public.event_attendees TO service_role;

DROP POLICY IF EXISTS "events_select" ON public.events;
CREATE POLICY "events_select"
  ON public.events
  FOR SELECT
  TO authenticated
  USING (
    public.current_app_role() = 'Admin'
    OR (
      lead_id IS NOT NULL
      AND (
        public.current_app_role() = 'Viewer'
        OR (
          public.current_app_role() = 'Seller'
          AND EXISTS (
            SELECT 1 FROM public.leads l
            WHERE l.id = lead_id AND l.responsable = auth.uid()
          )
        )
      )
    )
    OR (
      lead_id IS NULL
      AND public.current_app_role() = 'Seller'
      AND (created_by = auth.uid() OR public.is_event_attendee(id))
    )
  );

DROP POLICY IF EXISTS "events_insert" ON public.events;
CREATE POLICY "events_insert"
  ON public.events
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND (
      public.current_app_role() = 'Admin'
      OR (
        public.current_app_role() = 'Seller'
        AND (
          lead_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.leads l
            WHERE l.id = lead_id AND l.responsable = auth.uid()
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "events_update" ON public.events;
CREATE POLICY "events_update"
  ON public.events
  FOR UPDATE
  TO authenticated
  USING (public.can_write_event(id))
  WITH CHECK (
    public.current_app_role() = 'Admin'
    OR (
      public.current_app_role() = 'Seller'
      AND (
        (
          lead_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.leads l
            WHERE l.id = lead_id AND l.responsable = auth.uid()
          )
        )
        OR (lead_id IS NULL AND created_by = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "events_delete" ON public.events;
CREATE POLICY "events_delete"
  ON public.events
  FOR DELETE
  TO authenticated
  USING (public.can_write_event(id));

DROP POLICY IF EXISTS "event_attendees_select" ON public.event_attendees;
CREATE POLICY "event_attendees_select"
  ON public.event_attendees
  FOR SELECT
  TO authenticated
  USING (public.can_read_event(event_id));

DROP POLICY IF EXISTS "event_attendees_insert" ON public.event_attendees;
CREATE POLICY "event_attendees_insert"
  ON public.event_attendees
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_write_event(event_id));

DROP POLICY IF EXISTS "event_attendees_delete" ON public.event_attendees;
CREATE POLICY "event_attendees_delete"
  ON public.event_attendees
  FOR DELETE
  TO authenticated
  USING (public.can_write_event(event_id));
