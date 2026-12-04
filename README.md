# GallaDev Workspace

CRM for reviewing, qualifying, and managing leads for asesorías y gestorías. **Supabase (PostgreSQL) is the sole source of truth**. The Notion runtime has been removed.

> Formerly `Leads_CRM`. Production: [https://workspace.galladev.com](https://workspace.galladev.com).

**[Live demo](https://workspace.galladev.com/login)** — open the login page and choose **Entrar como visitante** (fictional data only). The UI is available in **Spanish** (default) and **English** via the ES/EN control.

<p>
  <img src="./docs/screenshots/dashboard.webp" alt="Dashboard" width="420" />
  <img src="./docs/screenshots/leads-list.webp" alt="Leads list" width="420" />
  <img src="./docs/screenshots/kanban.webp" alt="Kanban" width="420" />
</p>

## Quickstart

```bash
npm install
cp .env.example .env.local
# Set Supabase vars in .env.local (see below)
npm run dev
```

Open [http://localhost:3000/leads](http://localhost:3000/leads). The app syncs on load; you can also press **Sincronizar**.

## Demo

A passwordless visitor session shows the real UI with fictional leads only. It is **off unless** `DEMO_MODE_ENABLED` is `true` or `1`, and it also needs `DEMO_SESSION_SECRET` (16+ characters). Then the login page shows **Entrar como visitante**. The signed cookie lasts 4 hours, never reads or writes Supabase, and blocks settings, automations, team, ingest, email, and live AI. Set `DEMO_MODE_ENABLED=false` (or unset it) to turn the button off without a code change. The live demo is active at [https://workspace.galladev.com/login](https://workspace.galladev.com/login). The same page also shows a public **¿Qué es? / What is it?** section: text and screenshots, no session, alongside the visitor button. The section follows the login locale (ES/EN). Details: [operations guide](./docs/04-operations-user-guide/GDW_context.md) and [what-it-is.md](./docs/02-roadmap-delivery/what-it-is.md).

**AI and SerpAPI keys in production.** When `NODE_ENV=production` or `VERCEL_ENV` is set, the AI and SerpAPI API keys come only from server environment variables (`GROQ_API_KEY` / `AI_API_KEY`, `SERPAPI_API_KEY` / `SERP_API_KEY`). Keys in `data/settings.local.json` are ignored, never written, and `PATCH /api/settings` answers `400` with code `SECRETS_MANAGED_BY_ENV` if the body includes an `apiKey`. Settings shows those fields read-only. Provider and model stay editable. Outside Vercel you can opt out with `SETTINGS_SECRETS_FROM_FILE=true`. Local development is unchanged.

Minimal config:

```dotenv
LEADS_DB_PROVIDER=supabase
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<publishable-key>
SUPABASE_SECRET_KEY=<secret-key-never-commit>
# Browser client. Next inlines NEXT_PUBLIC_* at build time; use the same URL and publishable key.
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
AUTH_DISABLED=true
```

Sign-in is Supabase Auth (email + password). There is no self-signup: keep public sign-up disabled, and an Admin creates accounts in the Supabase Dashboard (Authentication → Users). The `on_auth_user_created` trigger inserts a `profiles` row with no role; the account sees a pending-access screen until an Admin assigns Admin, Seller, or Viewer in Settings → Equipo. `AUTH_DISABLED=true` skips login only when `NODE_ENV` is not `production`.

## Documentation

- [Documentation overview](./docs/00-overview/GDW_context.md) ([español](./docs/00-overview/GDW_context.es.md))
- [Business and product context](./docs/01-business-product/GDW_context.md) ([español](./docs/01-business-product/GDW_context.es.md))
- [Roadmap and delivery](./docs/02-roadmap-delivery/GDW_context.md) ([español](./docs/02-roadmap-delivery/GDW_context.es.md))
- [Company email — Correo module in GDW, decision 29 Sep 2026](./docs/02-roadmap-delivery/company-email.md) ([español](./docs/02-roadmap-delivery/company-email.es.md))
- [Architecture and integrations](./docs/03-architecture-integrations/GDW_context.md) ([español](./docs/03-architecture-integrations/GDW_context.es.md))
- [Operations and user guide](./docs/04-operations-user-guide/GDW_context.md) ([español](./docs/04-operations-user-guide/GDW_context.es.md))
- [UX and AI contracts](./docs/05-ux-ai-contracts/GDW_context.md) ([español](./docs/05-ux-ai-contracts/GDW_context.es.md))
- [History and maintenance](./docs/06-history-maintenance/GDW_context.md) ([español](./docs/06-history-maintenance/GDW_context.es.md))

## Stack

Next.js App Router, React, TypeScript, Tailwind CSS, Lucide, TanStack Query, Zustand, Supabase (`@supabase/ssr`, `@supabase/supabase-js`), Resend, Groq.

## Verification

```bash
npm run lint
npx tsc --noEmit
npm run test:unit
npm run test:component
npm run build
npm run test:e2e
```

See [Testing](./TESTING.md) and the [roadmap and delivery context](./docs/02-roadmap-delivery/GDW_context.md) before assuming roadmap sections are complete.

## Web ingest emails

After a successful `POST /api/ingest/lead` (created or deduped), the app sends with Resend:

- Receipt to the visitor (`email` from the payload)
- Internal notice to `EMAIL_NOTIFY_TO`

Fail-open: if the key is missing or Resend fails, the lead **is still saved** and the API answers 201/200.

Variables (names; values in Vercel, never in git): `RESEND_API_KEY` (**full access** — required to read inbound bodies via the Receiving API; `sending_access` alone yields empty bodies), `EMAIL_FROM_CLIENTS`, `EMAIL_NOTIFY_TO`, optional `EMAIL_REPLY_TO`. Company mailbox setup and the one-shot body backfill (`POST /api/email/backfill-bodies`, Admin only): [company-email.md](./docs/02-roadmap-delivery/company-email.md).

Not used for marketing or nurturing lists.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) ([español](./CONTRIBUTING.es.md)) for branches, commits, tests, and the PR process. By participating you agree to our [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) ([español](./CODE_OF_CONDUCT.es.md)); report vulnerabilities privately per [`SECURITY.md`](./SECURITY.md) ([español](./SECURITY.es.md)).
