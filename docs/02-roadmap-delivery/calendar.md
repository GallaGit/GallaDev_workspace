# Calendar — Future Requirement

> **Status:** proposed; C1 done (`events` and `event_attendees` tables, RLS and domain; PR #141); C2 done (events API and `GET /api/calendar`; PR #142); C3 (`/calendario` UI and the lead record appointments block) in progress; the rest not implemented · requirements from Ociel; the rest is a draft pending validation · **Updated:** 2026-11-30
> **Do not present as current behaviour:** the `events` table (C1), the `/api/events` routes and `GET /api/calendar` (C2) exist and, once C3 is merged, so do the `/calendario` page and the lead record appointments block; the `/api/calendar/google*` routes and the Google integration do **not** exist.
> Spanish version (primary): [`calendar.es.md`](./calendar.es.md).

## 1. Context and goal

Today GDW has no time view: lead follow-up dates live in the lead record, and project work (spec [`projects-issues.md`](./projects-issues.md)) has no due dates yet. Ociel wants a calendar with three pieces, all requested:

1. **Due dates** of issues and projects.
2. **Appointments and calls** (GDW's own events, normally with a lead; also internal meetings without a lead).
3. **Google Calendar sync**, per user, GDW → Google first and two-way as a later phase.

### What exists today

| Piece | Current fact |
| --- | --- |
| Roles | Enum `public.app_role`: `Admin`, `Seller`, `Viewer`; `profiles.role`. The `Dev` role is **proposed** (D6 of the Projects/Issues spec), not created. |
| Lead visibility | Single `leads.responsable`; Admin reads/writes all; Seller only `responsable = auth.uid()`; Viewer reads all, no writes. Helpers in `src/lib/leads/lead-access.ts` (`canReadLead`, `canWriteLead`). |
| Lead dates | `leads.next_follow_up` (type `date`, no time) and last-contact dates. No timed events, no explicit time zone. |
| Audit | `public.audit_log` ([`audit-trail.md`](./audit-trail.md)): `entity.verb`, server-only writes via `logAudit`, `lead_id` so a Seller sees events of their leads. |
| Email | "Correo" (`/correo`), spec [`company-email.md`](./company-email.md). The only outbound channel (Resend). |
| Google | The repo has no Google integration (no OAuth, no Calendar API). Supabase Auth uses email and password. |
| Secrets | AI keys are stored server-side only (Settings). There is no per-user OAuth token store today. |
| Time zone | No policy defined in the repo. This spec sets one (section 6). |

**Dependency on Projects/Issues (decided, D1).** The Projects/Issues spec had no `due_date`; it now includes `projects.due_date` and `issues.due_date` (type `date`) in its P1 and P4 migrations ([`projects-issues.md`](./projects-issues.md), D7). The Calendar reads them. Until those PRs exist, the calendar only shows events and lead follow-ups.

## 2. Glossary

| Term | Meaning |
| --- | --- |
| **Event** | A row of `events`: appointment, call or other, with date and time. Normally tied to a lead; without a lead it is an internal meeting (D2). |
| **Type** | `call`, `meeting`, `other`. |
| **Calendar item** | Anything the calendar paints: own event, issue/project due date, or lead follow-up. |
| **Due date** | `due_date` (all-day, no time) of an issue or project. |
| **Follow-up** | `leads.next_follow_up` (all-day). Read-only in the calendar. |
| **Attendees** | Internal users invited to an event; if the event has a lead, they must have access to it (same idea as issue assignees). |
| **Google connection** | A user's OAuth link to their own Google Calendar. |
| **GDW calendar in Google** | A secondary "GDW" calendar created in the user's Google account, where GDW writes. Never the primary calendar (D3). |

## 3. Access rules (RBAC)

Consistent with existing RBAC. The lead visibility rule is reused.

| Role | Events with a lead | Due dates | Follow-ups | Google connection |
| --- | --- | --- | --- | --- |
| **Admin** | Sees and manages all. | Sees all. | Sees all. | Manages their own; sees who is connected (no tokens). |
| **Seller** | Only for **their** leads (`responsable = auth.uid()`): create, edit, delete. | Those of projects they can see. | Those of their leads. | Their own. |
| **Viewer** | Reads all events (as they read the whole portfolio), read-only. | Reads those of projects they can read. | Reads all. | May connect their Google **to receive only** (if Ociel approves, Q8); creates no events. |
| **Dev** (proposed) | **Never** sees lead appointments or calls. | **Only** those of issues and projects where they are a member. | No. | Not in v1. |

- An event inherits its lead's visibility: whoever cannot read the lead does not see the event. Events are not shared by project: if it has a `project_id`, a Dev member of that project **still does not see it**.
- **Events without a lead (D2, internal meeting):** seen only by their **creator**, their **attendees** and **Admins**. Not seen by Viewers (unless attendees, which they cannot be) nor Dev. An Admin or a Seller can create them.
- A Dev gets from the server only "due date" items of their projects, with title and project; no lead data beyond the name (D6).
- Attendees of an event **with a lead** are chosen only among users with access to that lead (Admins and the lead's Seller; Viewers are not assignable as active attendees, just as they are not issue assignees). On an event **without a lead** (D2) they can be Admins and Sellers; never a Dev (D5).
- Names by **display name**, never email (D4/D5 of Projects/Issues); "You"/"Someone else" stays on lead and audit.

## 4. User stories

**Admin:** I see the whole team's calendar, filter by user, type and project; I create or move any appointment; I see who has Google connected and can force a disconnect (revokes that user's link).

**Seller:** I schedule a call or meeting with one of my leads, with time, link or place and notes; I invite an Admin; I also create an internal meeting without a lead and invite whoever is needed; I see it in my calendar and, if I connected Google, it appears in my "GDW" Google calendar; I see due dates of projects of my leads and my follow-ups.

**Viewer:** I view appointments and dates read-only; I create and edit nothing.

**Dev:** I only see due dates of issues and projects where I am a member, in the calendar and in the detail; I see no lead appointments.

## 5. Proposed data model (PROPOSED)

No migration. Sketch for validation.

```sql
CREATE TYPE public.event_type AS ENUM ('call','meeting','other');

CREATE TABLE public.events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id      uuid NULL REFERENCES public.leads(id) ON DELETE CASCADE, -- NULL = internal meeting (D2)
  project_id   uuid NULL REFERENCES public.projects(id) ON DELETE SET NULL,
  type         public.event_type NOT NULL DEFAULT 'call',
  title        text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at    timestamptz NOT NULL,                 -- UTC
  ends_at      timestamptz NOT NULL,                 -- UTC
  all_day      boolean NOT NULL DEFAULT false,
  timezone     text NOT NULL DEFAULT 'Europe/Madrid', -- display zone (IANA)
  location     text NULL CHECK (location IS NULL OR length(location) <= 300),
  meeting_url  text NULL CHECK (meeting_url IS NULL OR meeting_url ~ '^https://'),
  notes        text NULL CHECK (notes IS NULL OR length(notes) <= 5000),
  created_by   uuid NOT NULL REFERENCES auth.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at >= starts_at),
  CHECK (lead_id IS NOT NULL OR project_id IS NULL)   -- no lead, no project in v1
);
CREATE INDEX ON public.events (lead_id);
CREATE INDEX ON public.events (starts_at);

CREATE TABLE public.event_attendees (
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

-- Dependency (Projects/Issues spec): due dates.
-- ALTER TABLE public.issues   ADD COLUMN due_date date NULL;
-- ALTER TABLE public.projects ADD COLUMN due_date date NULL;

-- Google sync (per user). Tokens never leave the server.
CREATE TABLE public.calendar_connections (
  user_id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  provider         text NOT NULL DEFAULT 'google' CHECK (provider = 'google'),
  google_email     text NOT NULL,                    -- visible only to the user and Admin
  scopes           text[] NOT NULL,
  refresh_token_enc bytea NOT NULL,                  -- encrypted server-side (AES-GCM), see §8
  key_version      smallint NOT NULL DEFAULT 1,
  gdw_calendar_id  text NULL,                        -- id of the secondary "GDW" calendar
  sync_direction   text NOT NULL DEFAULT 'push' CHECK (sync_direction IN ('push','two_way')),
  last_sync_at     timestamptz NULL,
  last_error       text NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  revoked_at       timestamptz NULL
);

CREATE TABLE public.event_google_links (            -- map GDW event <-> Google event
  event_id         uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  google_event_id  text NOT NULL,
  google_etag      text NULL,
  last_pushed_hash text NULL,
  PRIMARY KEY (event_id, user_id)
);
```

Notes:

- **One event, at most one lead (D2).** `lead_id` is optional: with a lead it is an appointment with that lead; without one it is an internal meeting. `project_id` is optional, only with a lead, and must belong to the same lead (trigger). Events without a lead carry no `lead_id` in audit (see section 9).
- **Derived items** (due dates and follow-ups) are **not copied** into `events`: they are read from `issues.due_date`, `projects.due_date` and `leads.next_follow_up` and merged in the API response, to avoid a second source of truth.
- **UTC time, zone for presentation.** `starts_at`/`ends_at` are `timestamptz` (UTC). `timezone` stores the IANA zone it was created with, to rebuild local time and for Google (section 6).
- **No recurrence in v1** (section 11).

### RLS (PROPOSED)

RLS enabled; `anon` has no access. Tokens and `calendar_connections` are touched by the server only.

- **`events` SELECT:** with a lead: Admin and Viewer all; Seller only if the lead is theirs (`EXISTS` on `public.leads`, which applies its RLS). **Without a lead (D2):** `created_by = auth.uid()`, or the user is in `event_attendees`, or is Admin; nobody else (not Viewer). **Dev never** (does not read `leads` and has no policy).
- **`events` INSERT/UPDATE/DELETE:** with a lead: Admin; Seller if the lead is theirs. Without a lead: Admin, or the creator if a Seller (attendees do not edit). Never Viewer or Dev.
- **`event_attendees`:** inherits from the event; a trigger checks `user_id` is an Admin or Seller and, if the event has a lead, has access to that lead (never Viewer or Dev).
- **`calendar_connections` and `event_google_links`:** no `authenticated` access via PostgREST; `service_role` only from API routes. The API returns to the user themselves `google_email`, status and last sync date; never the token.
- **Due dates:** visibility is that of `issues`/`projects` (members and roles from the Projects/Issues spec).
- App writes go through API routes that validate role plus RLS (defence in depth).

## 6. Time zone and dates

- **Default zone: `Europe/Madrid`.** Always stored in **UTC** (`timestamptz`); displayed in `Europe/Madrid` unless the user picks another (later preference, Q6).
- Due dates and follow-ups are **all-day** (`date`) and do not shift by zone: a `due_date` of 2026-12-01 is 1 December in any zone.
- DST changes (CET/CEST) are handled by the date library with the IANA zone, never by adding hours by hand. A "10:00 Madrid" event stays at 10:00 after the clock change.
- To Google a `dateTime` with an explicit `timeZone` (IANA) is sent, not just the offset.

## 7. Views and UX

- **PROPOSED** route `/calendario`, a "Calendario" entry in `app-sidebar.tsx`. A Dev, who does not see the CRM, **also** has "Calendario" (D5), but only with the due dates of their projects: no lead appointments and no internal meetings.
- **Views:** month, week, day and **agenda** (chronological list, the most useful on mobile). Week starts on Monday. "Today" button.
- **Items with colour/icon by source:** call, meeting, other, issue due date, project due date, lead follow-up. All-day items go in the top strip.
- **Filters** (in the URL): type (call/meeting/other/due dates/follow-ups), user (attendee or creator; Admin and Viewer can filter by anyone, a Seller only sees their own), project and lead.
- **Create:** clicking a slot opens the form (lead optional —without a lead it is an internal meeting— with search over accessible leads only; type, start/end, place or link, notes, attendees). Also from the lead page ("Schedule call") and from a project ("Schedule project meeting").
- **Move/resize** by dragging (Admin and Seller with access); Viewer cannot drag; keyboard: an "Edit time" menu.
- Clicking a due date opens the issue or project; a follow-up opens the lead page (if the role can read it).
- Event detail: title, type, time in the user's zone and in the event's zone if different, place, link (opens in a new tab with `rel="noopener noreferrer"`), notes, attendees by display name, Google sync status.
- Scheduling conflicts: a warning (not a block) if an attendee already has an overlapping event.
- ES/EN i18n and dates via `Intl` in the chosen zone.

## 8. Google Calendar sync

### Phases

| Phase | Direction | Scope |
| --- | --- | --- |
| **G1 (first)** | **GDW → Google**, one-way | GDW events where the user is an attendee (or creator) are created/updated/deleted in a secondary "GDW" calendar in their Google account. Changes made in Google do **not** flow back. |
| **G2 (later)** | **Two-way** | Time, title and deletion changes made in Google on GDW events are reflected in GDW; events created in Google are **not** imported unless decided later (Q11). |

### Per-user OAuth

- Each user connects **their own** account (OAuth 2.0 with consent and PKCE from the server). Nobody connects on behalf of another, not even an Admin.
- **Minimal scopes:** G1 uses only `https://www.googleapis.com/auth/calendar.app.created` (lets the app create and manage calendars it created and their events, without reading the rest of the personal calendar), plus `openid email` only to store `google_email`. **G2** would need to read changes on those same events, which that scope already covers; if other calendars had to be seen (e.g. free/busy availability), a wider scope would be requested and reviewed first. **Decision D3:** it never writes to the primary calendar; only to the "GDW" calendar (`calendar.app.created`). Full `calendar` is not requested.
- `access_type=offline` to obtain a refresh token; `prompt=consent` only the first time.
- The Google Cloud app (consent screen, verification if needed) is an external prerequisite to handle before G1 (Q13).

### Token storage

- Only the **refresh token** is stored, **encrypted server-side** (AES-256-GCM, key in a server environment variable, never on the client nor plain in the database), with `key_version` to rotate the key. The access token lives in memory and is renewed on the fly.
- `calendar_connections` is not readable by `authenticated`; no route returns tokens. Tokens are not written to logs or to `audit_log`.
- The encryption key is managed like the other server secrets (Vercel env); its rotation and custody are Ociel's call (Q14).

### Revocation and disconnect

- A "Disconnect Google" button in Settings (per user): the server calls Google's revocation endpoint, deletes the encrypted token and sets `revoked_at`; `event_google_links` is kept or cleaned per Q15 (events already created in Google are not deleted without consent, or are, as chosen).
- If Google returns `invalid_grant` (token revoked from the Google account), the connection gets `revoked_at` with `last_error` and the UI asks to reconnect; no endless retries.
- If the user loses access (role changed, account deleted, a Seller who stops being the lead's responsible), the server stops pushing those events and, in G1, deletes from their calendar the ones for leads they can no longer see (Q16).
- An Admin can disconnect a user (e.g. when offboarding), never read the token.

### Sync and conflict rules

- **Source of truth: GDW.** In G1 the local change always wins; a change made in Google is overwritten on the next push (noted in the help text).
- **Identity:** `event_google_links` maps `event_id` ↔ `google_event_id`; `last_pushed_hash` avoids redundant pushes; events are created with a private extended property `gdw_event_id` to reconcile after failures.
- **Idempotency and retry:** pushing is asynchronous (queue/job; mechanism to choose, e.g. Vercel Cron as in other specs) with exponential retry and a cap; a Google failure **does not** block or roll back the save in GDW (same fail-open stance as audit and email sending).
- **G2, conflicts:** GDW's `updated_at` is compared with Google's `updated` and `etag`. The most recent wins per time/title field; if both changed since the last sync, **GDW wins** and the conflict is logged. Deleted in Google ⇒ in GDW the event is marked "cancelled in Google" and not deleted (Q17). A Seller cannot move in Google an event of a lead that is no longer theirs.
- **Data leaving GDW (D4):** only the **lead name**, the **title**, the **time** and the **meeting link**. **Never** lead contact data (email, phone, manager), nor notes, nor place, nor AI analysis. An event without a lead sends no lead name. The set is fixed: there is no user preference to widen it. Attendees are **not** invited by email from Google in v1 (no `sendUpdates`), so as not to email leads or colleagues by accident.
- Google API rate limits respected (backoff on 403/429).

## 9. Audit events

`entity.verb` format (the `audit_log` format CHECK already accepts it). Server-only writes via `logAudit`. `events` events with a lead carry `lead_id`, so a Seller sees them under the same rule as the rest; events **without a lead** carry no `lead_id` and only an Admin sees them in audit (creator and attendees do not, until decided otherwise); **titles, notes, locations and links are not stored** in the diff: only field names, ids and counters.

| Action | Source | Diff / `meta` |
| --- | --- | --- |
| `event.created` | `POST /api/events` | `meta`: `type`, `projectId`, attendee count |
| `event.updated` | `PATCH /api/events/:id` | fields by name; `starts_at`/`ends_at`/`type` before→after |
| `event.deleted` | `DELETE /api/events/:id` | `meta.type` |
| `event.attendees_changed` | `PUT /api/events/:id/attendees` | `meta`: `added`, `removed` (ids) |
| `calendar.google_connected` | OAuth callback | `meta`: `direction`; never tokens or email |
| `calendar.google_disconnected` | `DELETE /api/calendar/google` or Admin disconnect | `meta`: `reason` (`user`, `admin`, `revoked`) |
| `calendar.google_sync_failed` | sync worker | `meta`: error code, no body |
| `calendar.sync_direction_changed` | `PATCH /api/calendar/google` | `direction` before→after (G2) |

`entity` = `event` or `calendar_connection`; `entity_id` = id. `calendar.*` events carry **no** `lead_id` and are visible to the user themselves and Admin (same rule as the non-lead audit events). No audit for demo visitors or with `AUTH_DISABLED`. Due dates are audited through `issue.*`/`project.*` of the other spec (`issue.updated` with `due_date` in the safe-field list).

## 10. API routes (sketch, PROPOSED)

All require a session (`requireApiSession`). Event writes: Admin and Seller with access to the lead; Viewer and Dev get 403 `forbidden`. An event-access helper reuses `canWriteLead` on the event's lead.

| Method and route | Description |
| --- | --- |
| `GET /api/calendar?from&to&types&user&project&leadId` | Range of items: events + due dates + follow-ups, filtered by role (a Dev only gets due dates of their projects). Range-paged, max 366 days. |
| `POST /api/events` | Create `{ leadId?, projectId?, type, title, startsAt, endsAt, allDay?, timezone?, location?, meetingUrl?, notes?, attendees? }`. |
| `GET/PATCH/DELETE /api/events/:id` | Detail, edit and delete. |
| `PUT /api/events/:id/attendees` | `{ userIds: [...] }`; validates lead access. |
| `GET /api/events/:id/attendees/assignable` | Possible attendees (display name only). |
| `GET /api/calendar/google` | Own connection status (connected, direction, last sync, error). |
| `GET /api/calendar/google/connect` | Starts OAuth (redirects to Google with a signed `state`). |
| `GET /api/calendar/google/callback` | Receives the code, stores the encrypted refresh token, creates the "GDW" calendar. |
| `PATCH /api/calendar/google` | Changes preferences (fields that travel, direction in G2). |
| `DELETE /api/calendar/google` | Disconnects and revokes. |
| `POST /api/calendar/google/sync` | Forces a sync (rate-limited). |
| `GET /api/calendar/google/connections` | Admin only: who is connected (no tokens or Google email). |

Errors use the `{ error, code }` shape. Validation with domain schemas (`src/lib/domain/`). Rate limiting with the existing `consumeRateLimit` on create, sync and OAuth.

## 11. Out of scope for v1

Recurring events, email invitations to leads or attendees, `.ics` files (import/export), calendar shared with the client (portal), reminders and notifications (email, push, mobile), automatically created video calls (Meet/Zoom), lead self-booking (booking link), free/busy availability, team views with workload, Outlook/iCloud or other providers, importing events created in Google, two-way sync (G2 is a later phase), timed due dates for issues, per-user time zone, holidays, Dev access to appointments, and real-time collaborative editing.

## 12. Acceptance criteria (v1 without Google)

1. A Seller only sees and creates events of their leads, plus internal meetings they created or were invited to; an Admin all; a Viewer reads events with a lead and writes nothing (403, RLS rejects); a Dev gets no events or follow-ups, only due dates of their projects.
2. `due_date` appears on issues and projects (after its migration) and in the calendar only for those who see that issue or project.
3. Times are stored in UTC and shown in `Europe/Madrid`; a 10:00 event stays at 10:00 after the clock change.
4. Month, week, day and agenda work with filters by type, user and project.
5. Each mutation in section 9 creates an audit row with the right actor and no title or note text.
6. Attendees of an event with a lead can only be users with access to the lead; an event without a lead is seen only by its creator, its attendees and Admins.

Google criteria (G1): connect and disconnect revokes and deletes the token; no endpoint returns tokens; a Google failure does not prevent saving the event; no lead contact data leaves.

## 13. Decisions and open questions

### Decisions by Ociel (30 Nov 2026)

- **D1. `due_date` goes into the Projects/Issues migration.** `projects.due_date` and `issues.due_date` are `date` (all-day) in the P1 and P4 migrations of [`projects-issues.md`](./projects-issues.md) (D7 of that spec). The Calendar only reads them. Was Q1.
- **D2. Events without a lead.** Internal meetings may exist: `events.lead_id` is null. RLS: **creator + attendees + Admins**. No project in v1. Was Q2.
- **D3. Google writes to a separate "GDW" calendar** (`calendar.app.created` scope), **never the primary one**. Was Q12.
- **D4. Data sent to Google:** lead name, title, time and meeting link; **never** contact data or notes (nor the place). Was Q18.
- **D5. The Dev has a "Calendario" view** with only the due dates of their projects; no lead appointments and no internal meetings. Was Q9.

Original numbering is kept: Q1, Q2, Q3, Q4, Q5, Q6, Q7, Q9, Q10, Q12, Q18 and Q19 are resolved.

### Decisions by Ociel (25 Dec 2026)

- **Q3. Statuses: yes.** `events.status`: scheduled (`scheduled`, default), done (`done`), canceled (`canceled`), no-show (`no_show`). The types `call`, `meeting`, `other` are enough.
- **Q4. Marking done records an entry in `lead_activities`**, with an optional outcome note (`events.outcome_note`). Implemented in C2.
- **Q5. `next_follow_up` is display only:** all-day, read-only; no event is created when it is set.
- **Q6. Fixed `Europe/Madrid` in v1;** no per-user time zone preference.
- **Q7. Attendees = Admin and the lead's Seller;** no Dev, neither on events with a lead nor on internal meetings.
- **Q10. A Seller only sees their own events** (those of their leads); not other Sellers' events.
- **Q19. No email invitations in v1.**

### Open questions

8. **Viewer:** may they connect Google to receive appointments only, or not?
11. **G2:** import events created in Google (as "busy" or as appointments with a lead) or never?
13. **Google Cloud app:** who creates and maintains it (project, consent screen, verification)? Domain and redirect URIs.
14. **Encryption key:** a Vercel variable with manual rotation, or a key service? Who holds it?
15. **On disconnect:** are events already created deleted from the Google calendar, or left?
16. **Loss of access:** if a Seller stops being responsible for a lead, is the event deleted from their Google automatically?
17. **Deleted in Google (G2):** cancel the event in GDW, mark it "cancelled in Google", or ignore?
20. **Retention:** how long are past events kept, and does it fit the existing personal-data retention (12 months / 6 years)?
21. **Time zones for leads outside Spain:** is the lead's zone stored?
22. **Audit of internal meetings:** should their creator and attendees see them too (today Admin only, since there is no `lead_id`)?

## 14. Proposed small PRs

Migrations are applied by hand by Ociel in production, as with the other features. PRs C1–C3 are independent of Google and can go first.

| PR | Content | Depends on | Risk |
| --- | --- | --- | --- |
| C0 | **Done (30 Nov 2026):** D1–D5 resolved (Q1, Q2, Q9, Q12, Q18) and `due_date` settled in the Projects/Issues spec (D7 of that spec, no code changes). | — | — |
| C1 | **Done: merged (PR #141, 25 Dec 2026), migration applied.** Migration `events` (with nullable `lead_id`, D2) and `event_attendees` with RLS and triggers (attendees with lead access; meetings without a lead: creator, attendees and Admin); domain `src/lib/domain/event.ts`; RLS tests (Admin/Seller/Viewer/Dev). `due_date` is no longer a separate migration: it ships in P1/P4 of Projects/Issues (D1). | C0 | Medium (RLS) |
| C2 | **Done: merged (PR #142, 26 Dec 2026).** Events API + `GET /api/calendar` (events + follow-ups) and `event.*` audit; access helper with unit tests (Viewer and Dev 403). | C1 | Low |
| C3 | **In progress (26 Dec 2026).** `/calendario` UI: month/week/day/agenda, filters, form, block on the lead page; i18n; `Europe/Madrid` zone. | C2 | Medium (calendar UI) |
| C4 | Due dates in the calendar: reading `issues.due_date`/`projects.due_date` with role visibility (includes Dev member). | C3 and P1/P4 of Projects/Issues (`due_date`, D1) | Low |
| C5 | Google G1, part 1: token encryption, `calendar_connections` table, OAuth connect/callback/disconnect, `calendar.google_*` audit. No syncing yet. | C2 | High (OAuth and secrets) |
| C6 | Google G1, part 2: GDW → Google push ("GDW" calendar, `event_google_links`, queue with retry, no contact data), failure and loss-of-access rules. | C5 | High |
| C7 | Settings: "Google Calendar" screen (status, fields that travel, disconnect, sync now) and Admin connections view. | C5 | Low |
| C8 | E2E (Admin, Seller, Viewer, Dev) and accessibility polish; status update in the docs. | C3–C7 | Low |
| C9 | **Future:** Google G2 (two-way), conflict rules and `calendar.sync_direction_changed`. | C6, decisions Q11/Q17 | High |
