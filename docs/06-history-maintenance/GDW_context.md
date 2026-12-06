# History And Maintenance

## Historical sessions

This context consolidates the former dated session notes. Dates remain useful for traceability, but the entries are historical and do not override current code or Supabase behavior.

### 2026-09-04: development pass

Recorded the development baseline, product decisions, and the transition from a local single-user workspace toward staged SaaS validation.

### 2026-09-12: dark mode fix

Recorded the dark-mode correction and the visual verification needed after changing shared theme and layout behavior.

### 2026-09-12: compact lead filters

Recorded the compact lead-filter layout work and the responsive behavior expected by the Leads screen.

### Supabase cutover (PR #30)

Notion stopped being the runtime source of truth. Leads persist only in Supabase. The migration script stays in `docs/archive/` and is not wired into npm scripts.

### Supabase Auth (PR #37)

Email + password replaced the shared-password login. `AUTH_SECRET`, `AUTH_PASSWORD`, `SESSION_TTL_DAYS`, the session-epoch check, and `POST /api/auth/logout-all` are not part of the app. An Admin creates users in the Supabase Dashboard; `on_auth_user_created` leaves the profile without a role until an Admin assigns one. **Cerrar todas las sesiones** calls `supabase.auth.signOut({ scope: "global" })`.

### RBAC (PR #44)

Settings mutations are Admin-only. Lead writes and AI analysis are Admin or Seller. Viewer writes return 403. `GET /api/team` is Admin-only.

### M2 slices (PR #53, PR #54)

Slice 1: Lint & TypeCheck, Unit Tests, Component Tests, and E2E Tests are required on `master`. Slice 2: ingest 401/429/413 tests, `error.tsx` / `global-error.tsx`, and JSON logs from `src/lib/route-log.ts` (`route`, `status`, `errorClass`, `requestId`).

### Visitor demo (PR #55)

Passwordless read-only session (HMAC httpOnly cookie, off by default). `getSessionLeadRepository()` returns `DemoLeadRepository`. Pages `/settings` and `/email` redirect to `/leads`; blocked APIs return 403 `demo_readonly`.

### Product decision 26-27 Sep 2026 (Ociel)

The “What is it?” section (ES: «¿Qué es?») is on the login page, alongside “Entrar como visitante”: text and static fictional screenshots, no session, following the ES/EN locale switcher. The visitor demo stays; activation in Vercel Production is still pending. See `docs/02-roadmap-delivery/`.

## Known issues

### Demo can briefly show cached real leads after a real session (low priority)

Decision by Ociel, 6 Dec 2026: not a problem for now, documented only. Not implemented.

- **Symptom:** in the same browser, after using a real session (Admin), entering the demo (visitor cookie) briefly showed the real leads list. Reloading the page with the demo profile made the real data disappear. In an incognito window the demo only shows the fictitious seed data (“… Ejemplo …”, `demo-XX@example.com`).
- **Scope:** not a server-side leak. With the visitor cookie, `getSessionLeadRepository()` returns the demo repository and never opens Supabase; `/api/assistant/chat` returns 403 `demo_readonly` to visitors. External visitors on their own browser never see real data. Risk exists only on a shared device / same browser profile.
- **Likely cause:** client-side cache survives the switch from real session to demo: the TanStack React Query in-memory cache (`QueryClient` in `src/components/providers.tsx` / `app-providers.tsx`) is not cleared on demo enter/exit, and possibly the browser HTTP cache, because `/api/leads` responses do not send `Cache-Control: private, no-store` (other routes such as history, audit, login and demo enter/exit already do).
- **Possible fixes (not implemented):**
  1. On demo enter/exit call `queryClient.clear()` and use a hard navigation (`window.location.assign`) instead of client-side routing.
  2. Sign out the real Supabase session when entering the demo.
  3. Add `Cache-Control: private, no-store` (and `Vary: Cookie`) to `/api/leads` and other per-user JSON routes.
  4. Add an e2e test: log in as Admin, enter the demo, assert no real lead appears.
- **Note:** performance impact of the fixes is negligible; the app relies on the in-memory React Query cache, not the HTTP cache.

## Archive policy

Historical scripts are retained only when they help explain a migration or recovery path. `docs/archive/migrate-notion-to-supabase.mts` is not part of the runtime and must not be wired into package scripts without a deliberate review.

## Maintenance rules

- Update both language files when changing canonical product context.
- Keep current behavior separate from historical decisions.
- Do not treat `docs/archive/diagrams-notion-era/` as current architecture (it still shows Notion and `src/middleware.ts`). Describe the live path in `docs/03-architecture-integrations/` instead of copying that diagram.
- Do not store secrets, tokens, or production data in documentation.
