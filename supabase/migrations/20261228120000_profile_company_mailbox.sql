-- Buzón personal de empresa por cuenta (Admin o Seller).
--
-- IMPORTANTE: Ociel aplica este archivo manualmente en el SQL Editor de
-- Supabase antes de desplegar. No se aplica desde el repo.
--
-- hola@galladev.com es el buzón compartido y NO se guarda aquí. Cada perfil
-- puede tener un único buzón personal <local>@galladev.com, privado de su
-- dueño (la API lo hace cumplir; ni siquiera un Admin ve el de otro).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS company_mailbox text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_company_mailbox_format'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_company_mailbox_format
      CHECK (
        company_mailbox IS NULL
        OR (
          company_mailbox = lower(trim(company_mailbox))
          AND company_mailbox ~ '^[a-z0-9._+-]+@galladev\.com$'
          AND company_mailbox <> 'hola@galladev.com'
        )
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_company_mailbox_unique
  ON public.profiles (company_mailbox)
  WHERE company_mailbox IS NOT NULL;

-- Backfill idempotente: Ociel (Admin) conserva ociel@galladev.com.
UPDATE public.profiles p
SET company_mailbox = 'ociel@galladev.com'
FROM auth.users u
WHERE u.id = p.id
  AND lower(u.email) LIKE 'ociel.galla@%'
  AND p.company_mailbox IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles o
    WHERE o.company_mailbox = 'ociel@galladev.com'
  );
