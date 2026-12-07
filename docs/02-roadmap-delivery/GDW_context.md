# Roadmap And Delivery

## Delivery sequence

- **M1 Secure:** authentication, session invalidation, rate limits, body caps, security headers, and row-level isolation.
- **Minimum SaaS validation:** a second user completes the core workflow without seeing another user's leads.
- **M2 Solid:** broader tests, CI gates, observability, error handling, and documentation hardening.
- **M3 Commercial SaaS:** billing, first-party automation, realtime, and scale capabilities.

Optional enrichment checklist from bootcamp themes — does not replace this sequence: [`bootcamp-enrichment.es.md`](./bootcamp-enrichment.es.md).

## Current state

Supabase is the active persistence layer and sole source of truth. The current application includes leads, Kanban, email, Daily Work, statistics, duplicates, settings, Supabase Auth with RBAC (Admin, Seller, Viewer), ingestion endpoints, and AI analysis. There are no n8n integrations (removed 2026-10-13). There is no self-signup.

### M1 security baseline (2026-09-22)

- Explicit session checks on sensitive API routes (`requireApiSession`; 401 without session in production).
- **Superseded (PR #37):** “`AUTH_SECRET` mandatory in production” no longer applies. Sign-in is Supabase Auth (email + password). `AUTH_SECRET`, `AUTH_PASSWORD`, and `SESSION_TTL_DAYS` are not read. `AUTH_DISABLED` is fail-closed in production.
- Security headers (HSTS, CSP, frame/content-type/referrer/permissions).
- Shared rate limiter on public ingest, AI analysis (10 / 60s per user), `POST /api/demo/enter` (8 / 15 min per IP), and `POST /api/auth/login` (20 / 15 min per platform IP and 10 / 15 min per account), plus body caps on ingest and bulk PATCH. Upstash is used when configured; otherwise the limiter is per instance.
- Role-based RLS migration applied in Supabase (`app_role`: Admin/Seller/Viewer; `profiles.role`; per-role policies on `leads`/`lead_activities`).
- `zod` validation on lead PATCH bodies (`PATCH /api/leads/:id` and bulk PATCH).
- Hygiene done: MIT `LICENSE`, Dependabot (npm and GitHub Actions; opens PRs, does not merge them), and secret scanning with push protection (enabled).
- Dependabot ignores semver-major updates and groups updates weekly.
- Remaining M1 hygiene: **CodeQL only**. The repository is public, so GitHub’s default CodeQL setup does not require Advanced Security. There is still no CodeQL workflow, and CodeQL is not a required status check.

### M1 close / post-M1 in production (2026-09-24)

Production: `https://workspace.galladev.com`. `GET /api/health` returns `{"ok":true}` (the process answers HTTP; no session and no database).

- **RBAC High** (PR #44): settings mutations are Admin-only; lead writes and AI analysis are Admin or Seller; Viewer gets 403 on writes. `GET /api/team` is Admin-only. AI analysis uses the authenticated session (RLS), not `service_role` for normal user requests, with a cap of 10 requests / 60s. The UI gates actions from the session role.
- **Kanban, Statistics, and release hygiene** (PR #43): removed the dead Kanban “+ add card” control (it did not persist); Statistics chart-type selector (bars / donut / area); `GET /api/health`; MIT `LICENSE`; Dependabot.
- **M2 Slice 1 — CI gates on `master` (PR #53):** required and strict, with `enforce_admins` on: Lint & TypeCheck, Unit Tests, Component Tests, E2E Tests. CodeQL is not a required check. Required reviews are not above 0.

### M2 Slice 2 (PR #54, done)

- Ingest tests for `POST /api/ingest/lead` (`/api/ingest/n8n` returns 410 since 2026-10-10): 401 without a valid bearer, 429 from the in-memory limiter, 413 when the body exceeds the cap.
- `src/app/error.tsx` and `src/app/global-error.tsx` (retry / home). No Sentry SDK in the repo.
- Structured logs via `src/lib/route-log.ts` on ingest and analyze catches: JSON fields `route`, `status` when set, `errorClass`, `requestId` when a safe header id is already present.

### Visitor demo (PR #55, done, 2026-09-25)

Passwordless demo for recruiters and reviewers. It stays. `DEMO_MODE_ENABLED` defaults **off** when unset. When it is `true` or `1` and `DEMO_SESSION_SECRET` is set (at least 16 characters), the login page offers “Entrar como visitante”. An HMAC-signed httpOnly cookie (4 hours) resolves server-side through `getSessionLeadRepository()` to `DemoLeadRepository` (in-memory fictional leads). Visitor requests do not construct the Supabase session client or the service-role repository. Pages `/settings`, `/email`, and `/correo` redirect to `/leads`. Blocked APIs return 403 `demo_readonly`. `POST /api/demo/enter` returns 404 `demo_disabled`, 503 `demo_misconfigured`, or 429. `GET /api/session` returns `visitor: true`. Canned pain analyses ship on a few fictional leads. Turn the demo off by setting `DEMO_MODE_ENABLED=false` or removing the variable (no code change). Activation in Vercel Production is still pending. See the operations guide.

### Urgent priority — company email (decision 29 Sep 2026)

**Company email (`galladev.com`).** Ociel’s decision, 29 Sep 2026: only `hola@galladev.com` receives mail. No catch-all, no Gmail, no Google Workspace. Inbound and outbound both go through Resend . The inbox is the Correo module inside GDW (`/correo`), reusing auth, RBAC, and Supabase. **Implemented 30 Sep 2026 (PR #65).** Spec: [`company-email.md`](./company-email.md) (ES: [`company-email.es.md`](./company-email.es.md)). This replaces the 27 Sep recommendation (Cloudflare Email Routing).

This was item 1 and is already implemented (PR #65). The login “What is it?” section (spec [`what-it-is.md`](./what-it-is.md)) was implemented on 10 Nov 2026. The rest of v0.3.0 M2 work (CodeQL, Viewer E2E tests, audit trail, Notion mock cleanup) is already on `master`.

### Slice: «¿Qué es?» / “What is it?” (Ociel, 26-27 Sep 2026; implemented 10 Nov 2026)

Implemented on the login page. The visitor demo is not part of this slice: it stays as it is.

It sits alongside “Entrar como visitante”. The visible title is «¿Qué es?» in Spanish and “What is it?” in English, following the login locale switcher (added in PR #74, after the spec). Text and static screenshots with fictional data, no session. [`what-it-is.md`](./what-it-is.md) (ES: [`what-it-is.es.md`](./what-it-is.es.md)).

### M2 pending

- **CodeQL** (also the last M1 hygiene item). Not a required check. Public repo: default setup does not need Advanced Security.
- **Viewer E2E 403 tests.** CI E2E credentials are Admin and Seller only (`E2E_ADMIN_*`, `E2E_SELLER_*`, plus `E2E_TEST_*`). There is no Viewer secret, so the 403 write paths are covered by unit tests (`src/lib/auth/rbac-routes.test.ts`) and not by Playwright.
- ~~**Distributed rate limiting.**~~ **Done (commit `657c539`).** `src/lib/rate-limit.ts` uses a persistent Upstash quota (`@upstash/ratelimit`) when configured, with a per-instance in-memory fallback.
- ~~**Personal data retention.**~~ **Done (commit `833e856`).** Automatic deletion of personal data (12 months / 6 years).
- **Audit trail.** Implemented (leads, settings, roles, login/logout, Correo, merges and AI analysis). See below.

### Audit trail (implemented)

Who-did-what history for team work is specified in
[`audit-trail.md`](./audit-trail.md) (ES: [`audit-trail.es.md`](./audit-trail.es.md)).
Per-user identity (Supabase Auth + `profiles.role`) is in place. The first delivery records lead, settings, role and login/logout events; the second adds `email.received`, `email.replied`, `email.linked`, `email.archived`, `lead.merged` and `lead.ai_analyzed` (no migration, no email bodies or AI text).

### Proposed — pending validation

- **Client portal (project trace).** Specified, not implemented, and not part of M2. Spanish spec: [`client-portal.es.md`](./client-portal.es.md). When a lead becomes `Cliente`, a new `client` role (today `app_role` is only Admin, Seller, and Viewer) would see their project at `/portal`. Product decisions approved by Ociel on 26 Sep 2026.
- **Projects / Issues (per-lead work board).** Specified, not implemented. See [`projects-issues.md`](./projects-issues.md) (ES: [`projects-issues.es.md`](./projects-issues.es.md)). A lead has many projects; each opens an "Issues" board (Backlog, Todo, In Progress, In Review, Done, Canceled, Duplicate) modelled on Linear. It clashes with the client portal's `projects` table (open question Q1).
- **Future Projects/Issues ideas (after v1).** An AI agent inside GDW (triage, summaries, sub-issues) and an MCP server for external agents. Ideas only, not committed: see section 15 of [`projects-issues.md`](./projects-issues.md).
- **Internal AI Assistant — Beta (read-only).** Specified, not implemented. See [`ai-assistant.md`](./ai-assistant.md) (ES: [`ai-assistant.es.md`](./ai-assistant.es.md)). A chat inside GDW that queries leads (with activity, Lead Score and `next_follow_up`), email (`tsvector` search) and pipeline statistics through read-only tools, under the user's session and RLS (Admin, Seller, Viewer). Ociel's decisions (3 Dec 2026): Supabase `pgvector`, RAG for stable knowledge only (never live data), internal MCP layer in Beta with the external MCP server deferred, zero write tools, initial scope = data that exists today. Own `ai:assistant` rate limit and `assistant.*` audit events that never store prompts or responses.
- **Internal AI Assistant — A3 · Conversation history (proposed).** New slice in [`ai-assistant.md`](./ai-assistant.md) §11.1; A2 remains the email tools. Left panel with the user's chats (new, select, rename, delete; drawer on mobile) and right panel with the conversation; automatic title after the first exchange; persistence in `assistant_conversations` / `assistant_messages` with per-user RLS (Ociel's manual migration before merge); memory with a 400,000-token target budget and a rolling summary for what does not fit the model window (~131k with `gpt-oss-120b`). Changes the privacy rule: prompts and responses are now stored (audit still does not store them); proposed 12-month retention for archived chats, pending decision.
- **Calendar (due dates, lead appointments, Google Calendar).** Specified, not implemented. See [`calendar.md`](./calendar.md) (ES: [`calendar.es.md`](./calendar.es.md)). Depends on adding `due_date` to the Projects/Issues spec; Google sync is per user, GDW → Google first.
- **Email management inside GDW** («Correo», `/correo`). **Implemented 30 Sep 2026 (PR #65).** Same spec as company email: [`company-email.md`](./company-email.md) (ES: [`company-email.es.md`](./company-email.es.md)). The old placeholder (no spec) is closed by the 29 Sep 2026 decision.
- **Correo rich-text editor and content security (future phase).** Specified, not implemented (documentation only). Rich-text compose (formatting, palette colors, links, inline images, signatures) with strict HTML sanitization and antivirus/quarantine scanning for images and attachments. See [`email-rich-editor.md`](./email-rich-editor.md) (ES: [`email-rich-editor.es.md`](./email-rich-editor.es.md)).
- **Automated legal documentation package (lead → client).** Specified, not implemented (documentation only). When a lead becomes `Cliente`, GDW only *proposes* a package; an Admin-only approval gates generation of PDFs (private Supabase bucket, versioned templates), delivered as a Correo draft that Ociel reviews and sends manually. The document set follows the legal/fiscal agents' criteria of 2026-12-04 (by client type; origin only changes the art. 14 wording), with VIES validation, an ROI block for EU reverse charge, immutable invoice data (Verifactu-ready, external tool in v1) and retention periods. Ociel signs final PDFs locally with AutoFirma and uploads them for verification; his certificate is never stored. Templates need legal-agent review; [VERIFICAR] items stay open. See [`legal-docs.md`](./legal-docs.md) (ES: [`legal-docs.es.md`](./legal-docs.es.md)).

## Versioned roadmap

Versions follow SemVer (pre-1.0: a `feat` bumps the minor). GitHub milestones: `v0.3.0`, `v0.4.0`.

- **v0.1.0 (released 23 Sep 2026):** go-live Auth + Supabase (M1).
- **v0.2.0 (already on `master`, not yet released):** Correo module (hola@ / ociel@, compose, drafts, inbox, FTS search, attachments), English i18n, security findings SEC-005 to SEC-023 closed, gitleaks, n8n removal, persistent Upstash rate limiting, and automatic data retention.
- **v0.3.0 (rest of M2):** CodeQL, Viewer E2E 403 tests, audit trail, Notion mock cleanup, and the “What is it?” section.
- **v0.4.0+ (M3):** client portal, billing, realtime.

## Releases

Releases are automated with [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release-please.yml`, `release-please-config.json`, `.release-please-manifest.json`). On every push to `master`, the action reads Conventional Commits and keeps a release PR open that bumps `package.json` and updates `CHANGELOG.md`. Merging it (manually, by Ociel) creates the `vX.Y.Z` tag and the GitHub Release. `build`, `chore`, `ci`, `test`, `refactor`, and `style` are hidden from the changelog.

For the required CI to run on the release PR, create a fine-grained PAT (repo `GallaDev_workspace` only; Contents: Read and write; Pull requests: Read and write) and save it as the Actions secret `RELEASE_PLEASE_TOKEN`. Without it, the workflow uses `GITHUB_TOKEN` and CI does not trigger on that PR by itself.

## Delivery rules

Work is isolated with branches and environments, not repository copies. Product changes must update the canonical context and remain aligned with the code and database schema. Historical verification reports are evidence from their date, not guarantees about the current build.

## Acceptance evidence

Before calling a milestone complete, verify the relevant lint, TypeScript, unit, component, build, authentication, and RLS checks. Record failures and environment assumptions explicitly. Do not promote a future roadmap item to current behavior without code and verification evidence.
