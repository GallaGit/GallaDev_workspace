# Projects / Issues — Future Requirement

> **Status:** proposed, not implemented · requirements from Ociel; the rest is a draft pending validation · **Updated:** 2026-11-30
> **Do not present as current behaviour:** the tables `projects`, `issues`, `issue_comments`, `issue_assignees` and `issue_labels` do not exist, nor do the `/proyectos` page and `/api/projects` routes, nor any project audit events. Docs only: this spec ships no code and no migrations.
> Spanish version (primary): [`projects-issues.es.md`](./projects-issues.es.md).

## 1. Context and goal

GDW qualifies leads up to `Cliente`. When there is work to deliver (or track) for a lead, there is nowhere to organise it today. This spec adds a per-project work board, using **Linear** as the reference model (public docs: issues, projects, workflow statuses, sub-issues, comments, priority, labels, assignee, duplicates, attachments). It is adapted, not copied: section 3 lists where GDW deliberately differs.

Owner requirements (Ociel), unchanged:

1. A lead can have **many projects**; a project belongs to **exactly one lead** (1:N).
2. Navigation: a **"Proyectos"** folder/list shows all projects. Opening one opens its board, called **"Issues"**.
3. Columns/statuses: **Backlog, Todo, In Progress, In Review, Done, Canceled, Duplicate**.
4. Each issue: title as **H1**; description with **emojis and attachments**; **sub-issues**; **comments below, newest first**, with **threaded replies**.
5. Each issue: **3-level priority**, **one or more assignees**, and **one label**; creating a label is **free text** for now.

### What exists today

| Piece | Current fact |
| --- | --- |
| Roles | Enum `public.app_role`: `Admin`, `Seller`, `Viewer` (no `Dev`, see D6); `profiles.role`; `profiles` only has `id`, `role`, `created_at` (no name, see D5); helper `public.current_app_role()`. |
| Lead RLS | A Seller only sees leads with `responsable = auth.uid()`; Viewer reads the whole portfolio, read-only; Admin everything. |
| API RBAC | `requireApiSession`, `requireApiRole`, `requireAdmin`, `requireLeadWriter` (`src/lib/api-auth.ts`). Viewer: 403 `forbidden`. |
| Audit | `public.audit_log` implemented (see [`audit-trail.md`](./audit-trail.md)): append-only, server-only writes via `logAudit`, `action` in `entity.verb` format, columns `actor_id`, `actor_role`, `entity`, `entity_id`, `lead_id`, `diff`. |
| Storage | The repo has no buckets. [`client-portal.es.md`](./client-portal.es.md) proposes `project-files`; Correo proposes attachments in Storage. Neither exists yet. |
| Board | The lead Kanban exists (`src/components/kanban/kanban-board.tsx`, drag → `PATCH`). It is the UX reference for column dragging. |
| Team | `GET /api/team` (Admin only) lists users via `auth.admin.listUsers()`. Seller and Viewer see "You" / "Someone else" in audit. |

> **Client portal (decided 30 Nov 2026).** A single `projects` table, 1:N, is the source of truth. [`client-portal.es.md`](./client-portal.es.md) no longer uses a unique `projects.lead_id`: the portal references a specific project (`portal_enabled`). See D1.

## 2. Glossary

| Term | Meaning in GDW |
| --- | --- |
| **Project** | Work container tied to exactly one lead. A lead has 0..N projects. |
| **Issue** | Unit of work inside a project: title, description, status, priority, assignees, label. |
| **Sub-issue** | Issue with `parent_issue_id`. Belongs to the same project as its parent. |
| **Board (Issues)** | Kanban view of a project's issues, one column per status. |
| **Status** | Board column. Seven fixed values (section 6). |
| **Status category** | Semantic grouping: open, in progress, closed (section 6). |
| **Priority** | `high`, `medium`, `low`. Always one. |
| **Assignee** | User with access to the project (Admin, the lead's Seller or a Dev member of the project) assigned to the issue. An issue allows several. Viewers are not assignable. |
| **Dev** | Proposed role (D6): a developer who only sees projects an Admin adds them to. Cannot see the CRM. |
| **Project member** | A `project_members` row: an internal user (in practice a Dev) with explicit access to a project. |
| **Label** | Short free text, one per issue in v1. |
| **Duplicate** | Closed status with a `duplicate_of` link to the original issue. |
| **Thread** | Root comment plus its replies (`parent_comment_id`). |

## 3. Linear reference and deliberate differences

| Topic | Linear | GDW v1 | Reason |
| --- | --- | --- | --- |
| Hierarchy | Workspace → Team → Project → Issue. A project can span several issues and teams. | Lead → Project → Issue. No teams. | GDW's axis is the lead. |
| Statuses | Categories (Backlog, Unstarted, Started, Completed, Canceled); each team defines its own statuses. `Duplicate` is a status in the Canceled category. | Seven **fixed** statuses (Ociel). Mapped to categories in section 6. | Simplicity; no per-team configuration. |
| Priority | 5 levels (No priority, Urgent, High, Medium, Low). | **3 levels**: High, Medium, Low. No "none": default Medium. | Requirement. |
| Assignee | **One** per issue. | **Several** (`issue_assignees`). | Requirement. Changes "my issues" views and the filter. |
| Labels | Several per issue; groups; defined per team/workspace. | **One**, free text, no managed catalogue (table `labels` only dedupes and suggests). | Requirement "free text for now". |
| Sub-issues | Nested with no practical fixed limit; parent can auto-close. | Nested with a proposed depth cap of 2 (issue → sub-issue); no auto-close. | Avoid deep trees on a small board. See Q6. |
| Comments | Threads with replies, reactions, resolve thread; Markdown. | Threads with one reply level; **descending** order; no reactions or "resolve" in v1. | Ordering requirement; rest out of v1. |
| Duplicates | Marking a duplicate closes the issue and links the original. | Same: status `Duplicate` requires `duplicate_of`. | Keep the semantics. |
| Attachments | Files in description/comments and links (integration attachments). | Files in Storage, in description and comments. No integrations. | Scope. |
| Cycles, estimates, saved views, SLAs, templates | Exist. | **Out of v1** (section 12). | Scope. |

## 4. User stories per role

Consistent with existing RBAC. "Seeing" a project = being able to see its lead, **or being a project member** (Dev role, D6).

**Admin**
- I see all projects of all leads and create projects on any lead.
- I create, edit, move and delete (archive) any issue, sub-issue and comment.
- I assign issues to anyone with access to the project: Admins, the Seller responsible for its lead and Dev members of the project (D2, D6). Viewers are not assignable.
- I add and remove (Dev) members of a project (D6) and correct any user's display name (D5).
- I hard-delete a project or another user's comment (moderation).
- I review project audit in Settings → Change history.

**Seller**
- I only see projects of leads I can see (`leads.responsable = auth.uid()`).
- I create projects on my leads; I create and edit issues, sub-issues and comments there.
- I change status and priority, drag between columns, assign only users with access to that project (D2). Today, with a single `responsable` per lead, that is myself and the Admins.
- I edit/delete only my own comments.
- I do not see projects of other sellers' leads, nor their audit events.

**Dev (new role, D6)**
- I do not see the pipeline or the CRM: no lead list, no lead records, no Correo, no statistics. I land directly on "Proyectos".
- I only see projects an Admin added me to as a member, with minimal lead info: its name/company in the project header, no contact data.
- In those projects I create and edit issues and sub-issues, change status, comment and reply, upload attachments, and can be an assignee.
- I edit/delete only my own comments. I do not create projects (Q19), manage members, or see the global audit.

**Viewer**
- I see all projects and issues (as I see the whole portfolio), read-only.
- I cannot create, edit, drag, comment or attach. The UI hides or disables actions; the API returns 403 `forbidden` and RLS enforces it anyway.
- I can filter, open detail, and download attachments (signed URL).

**Demo visitor:** no write access (403 `demo_readonly`), as in the rest of the app.

## 5. Proposed data model (PROPOSED)

No migration exists. This is a sketch for validation; final names are fixed in the migration PR.

```sql
CREATE TYPE public.issue_status AS ENUM
  ('backlog','todo','in_progress','in_review','done','canceled','duplicate');
CREATE TYPE public.issue_priority AS ENUM ('high','medium','low');

CREATE TABLE public.projects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id     uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT, -- 1:N, no UNIQUE
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description text,
  due_date    date NULL,                           -- due date (all-day); read by the Calendar
  archived    boolean NOT NULL DEFAULT false,
  created_by  uuid NOT NULL REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.projects (lead_id);

CREATE TABLE public.issues (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  parent_issue_id uuid NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  number          integer NOT NULL,                -- sequential per project (GDW-12 in UI: see Q7)
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description     text,                            -- Markdown + Unicode emoji; attachments by reference
  status          public.issue_status NOT NULL DEFAULT 'backlog',
  priority        public.issue_priority NOT NULL DEFAULT 'medium',
  label           text NULL CHECK (label IS NULL OR length(label) BETWEEN 1 AND 40),
  duplicate_of    uuid NULL REFERENCES public.issues(id) ON DELETE SET NULL,
  position        double precision NOT NULL DEFAULT 0,  -- order within the column
  created_by      uuid NOT NULL REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  due_date        date NULL,                       -- due date (all-day); read by the Calendar
  closed_at       timestamptz NULL,                -- set on entering done/canceled/duplicate
  UNIQUE (project_id, number),
  CHECK (parent_issue_id IS NULL OR parent_issue_id <> id),
  CHECK (duplicate_of IS NULL OR duplicate_of <> id),
  CHECK ((status = 'duplicate') = (duplicate_of IS NOT NULL))
);
CREATE INDEX ON public.issues (project_id, status, position);
CREATE INDEX ON public.issues (parent_issue_id);

CREATE TABLE public.issue_assignees (
  issue_id    uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, user_id)
);

CREATE TABLE public.issue_labels (          -- "labels": suggestion catalogue, free text
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON public.issue_labels (lower(name));

CREATE TABLE public.issue_comments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id          uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  parent_comment_id uuid NULL REFERENCES public.issue_comments(id) ON DELETE CASCADE,
  author_id         uuid NOT NULL REFERENCES auth.users(id),
  body              text NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  edited_at         timestamptz NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.issue_comments (issue_id, created_at DESC);

CREATE TABLE public.issue_attachments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id      uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  comment_id    uuid NULL REFERENCES public.issue_comments(id) ON DELETE CASCADE, -- NULL = in description
  storage_path  text NOT NULL,   -- private bucket, e.g. issue-attachments/{project_id}/{issue_id}/{uuid}-{name}
  file_name     text NOT NULL,
  mime_type     text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  uploaded_by   uuid NOT NULL REFERENCES auth.users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
```

Notes:

- **`labels` vs. free text.** `issues.label` stores the text. `issue_labels` is only an autocomplete catalogue to avoid "Bug"/"bug"/"BUG". If Ociel prefers no catalogue, drop the table (Q5). When multiple labels per issue arrive, `issues.label` is replaced by a join table.
- **Sub-issues.** `parent_issue_id` may only point to an issue of the **same `project_id`** (trigger) and, in v1, to an issue that is not itself a sub-issue (depth 2).
- **Threads.** `parent_comment_id` may only point to a root comment of the same `issue_id` (trigger): replies to replies are flattened to the root.
- **Comment order.** The API returns roots by `created_at DESC`. Replies inside a thread go **ascending** (chronological) so they read as a conversation; a design decision to confirm (Q8).
- **Attachments.** Private bucket `issue-attachments`, 50 MB per file (consistent with portal and Correo), short-lived signed URL, never a public URL. Emoji are Unicode in `description`/`body` (no table). Images inserted in the description are referenced by `issue_attachments.id`.
- **`number`.** Sequential per project, assigned server-side inside a transaction.
- **`updated_at`** via trigger; `closed_at` is set by the API on moving to a closed status and cleared on reopen.

**`project_members` and the `Dev` role (D6).** This table name is new and distinct from the portal's client accounts (renamed to `portal_members` in [`client-portal.es.md`](./client-portal.es.md)).

```sql
-- PROPOSED — sketch. Requires extending enum app_role (ADD VALUE 'Dev') and the CHECKs
-- that list roles (e.g. audit_log.actor_role); migration applied by hand by Ociel.
CREATE TABLE public.project_members (
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by   uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

ALTER TABLE public.profiles ADD COLUMN display_name text NULL
  CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 80); -- D5
```

### RLS (PROPOSED)

RLS enabled on every table; `anon` has no access.

- **`projects` SELECT:** Admin and Viewer all; Seller only if `EXISTS` on `public.leads` for that `lead_id` (lead RLS already applies `responsable = auth.uid()`), the same pattern as `audit_log`; **Dev only if a member** (`EXISTS` in `project_members` with `user_id = auth.uid()`). A Dev does not read `public.leads`: the lead name for the header is served by the server with just that field (D6).
- **`projects` INSERT/UPDATE:** Admin, and Seller with access to the lead. Never Viewer; never Dev (Q19). DELETE Admin only; the app archives (`archived`).
- **`issues`, `issue_assignees`, `issue_labels` (read/write), `issue_comments`, `issue_attachments`:** inherit via `EXISTS` on a visible `projects` row, which includes Dev members. Write: Admin, Seller with project access and Dev member. Viewer SELECT only.
- **`issue_comments` UPDATE/DELETE:** author (Seller or Dev) or Admin.
- **`issue_assignees`:** a trigger checks `user_id` is an Admin, a Seller **with access to the project** (same rule as `canWriteLead`: `leads.responsable = user_id`) or a Dev member of the project. It rejects Viewers, Sellers without access and non-member Devs, enforced by the database and not only the UI (D2).
- **`project_members`:** SELECT for Admin and for the user themselves (own rows); INSERT/DELETE Admin only (Q20: the lead's Seller too?). Trigger: `user_id` must have role `Dev` (or `Seller`, Q20). Removing a Dev also deletes their `issue_assignees` rows in that project.
- **Storage:** private bucket; `storage.objects` policies analogous (read via `EXISTS` on a visible `issue_attachments`; upload only by server with the service role or an equivalent policy). No `anon` access.
- **App writes** go through API routes that validate role (`requireLeadWriter`-style) and RLS as well; defence in depth.
- If a lead is reassigned and the Seller loses access, they also lose its projects (direct consequence of inheriting RLS).
- **Archived lead:** projects stay visible but read-only (Q9).

## 6. Status semantics

| Status | Label | Category (Linear) | Closed? |
| --- | --- | --- | --- |
| `backlog` | Backlog | Backlog | No |
| `todo` | Todo | Unstarted | No |
| `in_progress` | In Progress | Started | No |
| `in_review` | In Review | Started | No |
| `done` | Done | Completed | **Yes** |
| `canceled` | Canceled | Canceled | **Yes** |
| `duplicate` | Duplicate | Canceled | **Yes** |

Rules:

- **Closed** are `done`, `canceled` and `duplicate`: they set `closed_at`, leave the "open" counters, and can be hidden with the "Hide closed" filter.
- **`duplicate` requires `duplicate_of`.** Dragging to that column opens an original-issue picker (search within the same project, and across projects of the same lead if Ociel approves, Q10). It cannot point to itself or to another duplicate (resolved to the root).
- Leaving `duplicate` clears `duplicate_of`.
- **Free transitions** among the seven statuses (like the lead Kanban); no strict state machine. Reopening (closed to open) clears `closed_at`.
- **Sub-issues:** the parent's status is not derived from its children in v1; the detail shows a "2/5 done" indicator. Closing a parent with open children asks for confirmation (no auto-close).
- New issues default to `backlog` (or the column the "+" was pressed in).

## 7. Board UX

**Navigation**

- Dev role: after login lands on `/proyectos` (not the Dashboard), and the sidebar only shows "Proyectos" and Settings (their display name). `src/proxy.ts` and `requireApiRole` return 403 on CRM routes, as for other roles without access.
- **"Proyectos"** entry in `app-sidebar.tsx` → `/proyectos`: list of all projects (name, lead, open issue count, last activity), with search and lead filter. "New project" button (pick a lead; the lead page also has a "Projects" block with a shortcut and "New project" pre-bound to that lead).
- Opening a project → `/proyectos/[id]` shows the **"Issues"** board.

**Board**

- Seven columns in the order of section 6, with counters. `Canceled` and `Duplicate` may be collapsed by default (UX decision to confirm).
- Card: number, title, priority chip, assignee avatars (stacked, max 3 + "+N"), label, sub-issue and comment indicators.
- **Drag between columns** and reorder within one (`position`); optimistic update with rollback if the API fails (like `patchStatus` in the lead Kanban). Dropping on `Duplicate` opens the original picker.
- **Filters** (combinable, in the URL as query params): priority (multi), assignee (multi, including "Me" and "Unassigned"), label (text/autocomplete), hide closed. With multiple assignees, filtering by a person shows the issue if they are **one of** the assignees.
- Viewer: drag and "+" disabled.
- Quick create: "+" in the column header (title only; the rest later).
- Accessibility: keyboard alternative to dragging ("Move to…" menu on the card); ES/EN i18n.

## 8. Issue detail UX

- Opens as a side panel/modal with its own URL (`/proyectos/[id]/issues/[n]`).
- **Title as H1** (a single `<h1>` per view), inline-editable for those who can write.
- **Description:** Markdown editor with **emojis** (picker and direct Unicode) and **attachments** via drag/paste; inline images, other files as a downloadable list. 50 MB per file cap.
- Properties in a sidebar: status, priority (high/medium/low), assignees (multi-select), label (free text with suggestions), **due date** (optional, date picker), project/lead (link to the lead page), dates, `duplicate_of` when applicable.
- **Sub-issues:** list under the description with status, assignees and "+ Add sub-issue"; each opens its own detail and shows its parent in the header.
- **Comments below the issue, newest first.** A new-comment box above the list; each comment has "Reply" and replies appear indented under their root. Edit/delete own; Admin moderates. Deleted comments with replies leave "Comment deleted".
- Issue **history** (status, priority, assignee changes) from `audit_log`, like the lead's "History" section.

## 9. Audit events

`entity.verb` format (already accepted by the `audit_log` format CHECK; **no constraint change needed**, though a migration may be wanted for indexes on new entities). Server-only writes via `logAudit`. `lead_id` is always filled (a project hangs from a lead), so a Seller sees these events under the same rule as the rest. Description and comment text is **not** stored in the diff (field names, ids and counters only), as elsewhere in audit.

| Action | Source | Diff / `meta` |
| --- | --- | --- |
| `project.created` | `POST /api/projects` | fields; `meta.leadId` |
| `project.updated` | `PATCH /api/projects/:id` | name/description by field name only |
| `project.archived` | `DELETE /api/projects/:id` | `["archived"]` |
| `project.member_added` | `PUT /api/projects/:id/members/:userId` | `meta`: `userId` (never email) |
| `team.user_invited` | `POST /api/team/invite` (opcional, D7c) | `meta`: id y rol; sin correo |
| `project.member_removed` | `DELETE /api/projects/:id/members/:userId` | `meta`: `userId`, number of assignments removed |
| `profile.display_name_changed` | `PATCH /api/profile` (D5) | `["display_name"]` only, no values |
| `issue.created` | `POST /api/projects/:id/issues` | `meta`: `number`, `parentIssueId` |
| `issue.updated` | `PATCH /api/issues/:id` | title/description by name; `label` before→after |
| `issue.status_changed` | same and `POST /api/issues/:id/move` | status before→after; `meta.duplicateOf` |
| `issue.priority_changed` | same | priority before→after |
| `issue.assignees_changed` | `PUT /api/issues/:id/assignees` | `meta`: `added`, `removed` (ids) |
| `issue.archived` | `DELETE /api/issues/:id` | `["archived"]` (v1 proposes soft delete; see Q11) |
| `comment.created` | `POST /api/issues/:id/comments` | `meta`: `commentId`, `parentCommentId`, attachment count |
| `comment.edited` | `PATCH /api/comments/:id` | `["body"]` only |
| `comment.deleted` | `DELETE /api/comments/:id` | `meta.commentId`; an Admin deleting another's comment shows in `actor_role` |
| `attachment.added` | `POST /api/issues/:id/attachments` | `meta`: `attachmentId`, size, type |
| `attachment.removed` | `DELETE /api/attachments/:id` | `meta.attachmentId` |

One row per mutation; if a PATCH mixes fields, precedence is status > assignees > priority > rest (as for leads). `entity` = `project`, `issue`, `comment`, `attachment`; `entity_id` = the matching id. No audit for demo visitors or with `AUTH_DISABLED`.

## 10. API routes (sketch, PROPOSED)

All require a session (`requireApiSession`). Writes: Admin, Seller with access and Dev member, plus RLS; Viewer gets 403 `forbidden`. A Dev gets 403 on any lead route. A `requireProjectWriter`-style helper is needed (today's `requireLeadWriter` does not cover Dev).

| Method and route | Description |
| --- | --- |
| `GET/PUT/DELETE /api/projects/:id/members` | List and manage members (add/remove Admin only; read for members). |
| `PATCH /api/profile` | A user edits their own `display_name` (D5); an Admin can correct another's via `PATCH /api/team`. |
| `GET /api/projects` | List (filters `leadId`, `q`, `archived`; paginated). |
| `POST /api/projects` | Create `{ leadId, name, description? }`. |
| `GET/PATCH/DELETE /api/projects/:id` | Detail, edit, archive. |
| `GET /api/projects/:id/issues` | Board issues (filters `priority`, `assignee`, `label`, `status`, `includeClosed`). |
| `POST /api/projects/:id/issues` | Create `{ title, description?, status?, priority?, label?, assignees?, parentIssueId? }`. |
| `GET/PATCH/DELETE /api/issues/:id` | Detail (with sub-issues and attachments), edit, archive. |
| `POST /api/issues/:id/move` | `{ status, position, duplicateOf? }` for dragging. |
| `PUT /api/issues/:id/assignees` | `{ userIds: [...] }` replaces the set. |
| `GET /api/issues/:id/comments` | Threads, roots `DESC`. |
| `POST /api/issues/:id/comments` | `{ body, parentCommentId? }`. |
| `PATCH/DELETE /api/comments/:id` | Edit/delete own (Admin any). |
| `POST /api/issues/:id/attachments` | Prepare upload (signed upload URL) and record metadata. |
| `GET /api/attachments/:id/url` | Short-lived signed download URL. |
| `GET /api/issues/labels` | Label suggestions (autocomplete). |
| `GET /api/projects/:id/assignable` | Assignable users: Admins, the lead's responsible Seller and Dev members of the project (D2, D6). No emails exposed to Seller/Viewer; display name or "You"/"Someone else" per the audit policy (D4). |

Errors use the existing `{ error, code }` shape. Validation with the domain schemas in `src/lib/domain/` (repo convention).

## 11. Acceptance criteria (v1)

1. A lead allows several projects; a project cannot have two leads, and cannot change lead (or only Admin, Q12).
2. "Proyectos" lists everything the role can see; a Seller does not see projects of other sellers' leads, neither via API nor direct RLS.
3. A Viewer writes nothing (API 403, RLS rejects); can read and download attachments.
4. The board shows the seven statuses and dragging persists status and order; dropping on `Duplicate` without an original does not complete.
5. Detail shows the title in an `<h1>`, description with emojis and attachments, sub-issues, and comments in descending order with nested replies.
6. Every issue always has a priority (high/medium/low), 0..N assignees and 0..1 free-text label.
7. Each mutation in section 9 creates an `audit_log` row with the right actor, with no text content.
8. Attachments are only served via signed URL and respect the 50 MB cap.

## 12. Out of scope for v1

Cycles/sprints and milestones, estimates and points, notifications (email, in-app, `@` mentions), issue subscriptions/following, reactions and "resolve thread" on comments, saved views and filters, configurable statuses/workflows, multiple labels and label groups, issue templates, relations beyond parent/duplicate (blocks/related), SLAs and timed due dates (the all-day due date **is** in v1, D7), import/export (CSV, Linear), integrations (GitHub, Slack), global full-text search, real-time collaborative editing, automations (auto-close, auto-archive), client access (that is the portal), List/Timeline views (board only).

## 13. Decisions and open questions

### Decisions by Ociel (30 Nov 2026)

**D1. A single `projects` table, 1:N (was Q1).** The new model wins: a lead/client can have many projects, that is normal. There is no `UNIQUE (lead_id)`. The client portal references a specific project instead of "the lead's project": [`client-portal.es.md`](./client-portal.es.md) is updated (`projects.portal_enabled`, `public_ref` only for portal projects).

**D2. Assignees: only those who already see the project (was Q4).** An issue assignee must be able to see the project, i.e. see its lead. A Seller can only assign a project's issues to users with access to that project. Viewers are not assignable (read-only). If a lead ever has several Sellers, the same rule applies.

How lead visibility works today (verified in the code and migrations `20260922000000_roles_rls.sql` and `20261002180000_least_privilege_signup_and_lead_rls.sql`, `src/lib/leads/lead-access.ts`, `src/lib/leads/enforce-lead-write.ts`):

- Each lead has **one** `leads.responsable` (nullable `uuid`, FK to `auth.users`). There is no members table and no multiple responsibles per lead.
- **Admin:** reads and writes every lead, including the unassigned queue (`responsable IS NULL`).
- **Seller:** reads and writes only leads with `responsable = auth.uid()`. Does not see the unassigned queue.
- **Viewer:** reads the whole portfolio (including the unassigned queue); no writes.
- **Reassignment:** an Admin may leave a lead unassigned or hand it to someone else. A Seller can only keep it assigned to themselves: they cannot return it to the queue or hand it over (`assignmentAllowed`, `enforce-lead-write.ts`).
- Child tables (`lead_activities`, `audit_log` rows with `lead_id`) inherit that visibility via `EXISTS` on `leads`.

*Updated by D6:* the assignable set is every Admin, the lead's `responsable` Seller and the project's Dev members (Viewer still not assignable). Consequence **today** without Dev: every Admin, plus the Seller who is the lead's `responsable`. If the lead has no responsible: Admins only. A Seller cannot assign another Seller (who cannot see the lead) or a Viewer. If the lead's `responsable` changes, issue assignments of whoever loses access are left dangling; the behaviour (remove them automatically and audit it as `issue.assignees_changed`) is fixed in the P1/P4 PR. The rule is enforced in the database (trigger on `issue_assignees`) and in the API, not only in the UI.

**D3. One portal-enabled project per lead in v1 (owner decision).** The partial unique index `projects_one_portal_per_lead` (`lead_id` where `portal_enabled`) is approved by Ociel for now. A lead can have many projects, but only one with a portal. See [`client-portal.es.md`](./client-portal.es.md).

**D4. Names shown by display name only, never email (was Q17).** Assignees and comment authors are shown by **display name**, never email, and only to users who already have access to that project (Admins, the lead's Seller and Dev members; the read-only Viewer sees names in issues of projects they can read). The name comes from `profiles.display_name` (D5); if empty, "Usuario sin nombre" is shown, never the email. This does not change the existing "You"/"Someone else" masking elsewhere (lead list, lead record, audit).
- *Rationale:* an email identifies a person outside the CRM and is not needed to work an issue; a name is. Limiting names to those who already see the project avoids turning issues into a team directory.
- *How names are served:* server-side only, minimal fields (`id`, display name; no email, role or other data), filtered by the project's own RLS; the client never queries `profiles` or `auth.users`. There is no team-listing endpoint for Seller or Viewer: all they get is `GET /api/projects/:id/assignable`, scoped to the project. `GET /api/team` stays Admin-only. Comment author names are resolved in the same thread response.
- *Requirement:* `profiles` has no name today (only `id`, `role`, `created_at`); a display-name field is needed, see Q18.

**D5. Display name: `profiles.display_name` (was Q18).** New column. Each user edits their name in Settings and an Admin can correct it. If empty, "Usuario sin nombre" is shown, never the email. It is the source of the names in D4.

**D6. New role `Dev` (developer).** Ociel initially thought Seller was the developer; it is not, so a separate role is needed. Proposed definition:
- A Dev **does not see** the pipeline or the CRM: no lead list, no lead records, no Correo, no statistics.
- Only accesses projects an Admin explicitly adds them to as a member (`project_members`).
- Inside those projects they create and edit issues and sub-issues, change status, comment and reply, upload attachments, and can be an assignee.
- Of the lead they only see the minimum: the lead/client name in the project header, no contact data (served by the server with that single field).
- Lands on "Proyectos" after login.
- **Migration:** requires extending the `app_role` enum (`ADD VALUE 'Dev'`) and the CHECKs that list roles (e.g. `audit_log.actor_role`, today `Admin/Seller/Viewer`), plus `AppRole` in `src/lib/auth.ts`, `isAppRole` and the user-signup trigger (which today creates `Seller`). Ociel applies it by hand in production.
- Project audit events carry `lead_id`; a Dev does not read `leads`, so they **do not see** them under the current rule (Q22).

**D7. Roles and permissions are managed in-app, Admin only, never by editing Supabase.**

What the Team section does today (verified in `src/app/api/team/route.ts` and `src/components/settings/settings-team.tsx`):
- Settings → Team is shown only to an Admin. `GET /api/team` (Admin only, `requireAdmin`) lists Auth accounts with their role (`null` if no profile yet) via the service role.
- `PATCH /api/team` `{ id, role }` changes the role with a per-user `<select>`. Today `ROLES = ["Admin","Seller","Viewer"]` and validation uses `isAppRole`. An Admin cannot remove their own Admin role. Rate limit 20 changes per minute per Admin and IP; body max 2 KB.
- It audits `team.role_changed` (`entity = profile`, `role` diff before→after). The app has no way to create or invite users: accounts are created in the Supabase Dashboard (Authentication → Users), and there is no `inviteUserByEmail` or `createUser` in the code.

What is documented here:
- **(a) `Dev` in the existing role selector.** `Dev` is added to `ROLES`, to `AppRole`/`isAppRole` and to the validation message of `PATCH /api/team`; no new screen. Still Admin only, same rate limit and same `team.role_changed` audit. Changing someone **from** `Dev` to another role removes their `project_members` and `issue_assignees` rows (and audits it).
- **(b) Project members, Admin only, in-app.** From the project page ("Members" tab: add and remove Devs, with search by display name) and, optionally, from Settings → Team (per user: "Projects" where they are a member). Calls `PUT/DELETE /api/projects/:id/members/:userId` (`requireAdmin`; the change cannot be made via PostgREST). Audits `project.member_added` / `project.member_removed`. The Admin sees the email on this screen only by being Admin (as in Team); other roles see names only (D4).
- **(c) Optional, future: "Invite user" in Settings → Team.** Today there is no public signup, and new accounts depend on the Dashboard. Proposal: an Admin enters an email and an initial role; the server (service role, `createSupabaseAdminClient`) calls `auth.admin.inviteUserByEmail` (or `generateLink` of type `invite` delivered by Resend, like the portal), creates the profile with that role, and audits `team.user_invited` (no plain email: `meta` with id and role). Admin only, with rate limit and body cap like `PATCH /api/team`. Important: today the `handle_new_user()` trigger creates `Seller` by default; an invited account should be born with the chosen role or with no access until the Admin assigns one. Not part of Projects/Issues v1.

**D7. `due_date` in the Projects/Issues migration (Ociel's decision, 30 Nov 2026, from the Calendar spec).** `projects.due_date` and `issues.due_date` are optional `date` columns (all-day, no time or zone) created in the P1 and P4 migrations. The Calendar reads them ([`calendar.md`](./calendar.md)): a user sees a due date only if they see that issue or project (a Dev only as a member). Changing them audits `issue.updated` / `project.updated` with `due_date` in the safe-field list (before→after). Both specs agree on this.

### Open questions

Original numbering is kept: Q1, Q4, Q17 and Q18 are resolved (D1, D2, D4, D5).

2. **UI naming:** "Proyectos" and "Issues" as-is, or Spanish "Incidencias/Tareas"? Show an identifier such as `GDW-12`?
3. **Internal only?** Will issues ever be shared with the client (portal), or never in v1?
5. **Label:** suggestion catalogue (`issue_labels`) or fully free text with no table? Required or optional? (Proposed: optional, single, 40 chars.)
6. **Sub-issues:** depth 2 or unlimited? May a sub-issue differ in status from its parent, and may the parent close with open children (confirmation proposed)?
7. **Numbering:** `number` per project or global? Visible prefix?
8. **Reply order inside a thread:** root comments are descending (requirement). Replies ascending (proposed) or also descending?
9. **Archived or `Descartado` lead:** are its projects read-only, visible or hidden? May projects be created on leads that are not `Cliente`?
10. **Duplicates across projects:** `duplicate_of` only within the project, or across projects of the same lead?
11. **Deletion:** are issues and comments hard-deleted or archived? And deleting a project with issues (archive proposed)? Must fit the existing personal-data retention policy.
12. **Can a project move to another lead?** Admin only?
13. **Canceled/Duplicate columns:** always visible or collapsed by default?
14. **Attachment quota and types:** 50 MB per file (as portal and Correo); any per-issue/project limit, blocked file types, expiry as in the portal (2 weeks) or keep indefinitely? Depends on the Storage quota.
15. **Comment editing:** time window, visible "edited" mark?
16. **Default priority:** Medium, or "no priority" as in Linear (not possible with 3 mandatory levels)?
19. **Dev: can they create projects?** Proposal: no; only Admin (and Seller on their leads) create them, and the Dev gets in by being added.
20. **Can a Seller add Devs** to projects of their leads, or only the Admin (initial proposal)? If so, other Sellers too?
21. **Dev and client portal:** does the Dev see whether the project has a portal (`portal_enabled`) and what the client publishes? Proposal: sees nothing of the portal, only issues.
22. **Dev and issue history:** does the Dev see the change history of issues in their projects? Today those events require being able to read the lead.
23. **Minimum lead data:** confirm the lead name is the only thing the Dev sees (lead status too?).
24. **Invite user (D7c):** done in this workstream or separately? Supabase invite or Resend? Which default role (or none) until the Admin assigns one? Must accounts be deactivated/deleted from the app?

## 14. Proposed small PRs

| PR | Content | Depends on | Risk |
| --- | --- | --- | --- |
| P0 | **Done (30 Nov 2026):** D1 and D2 resolved (Q1 and Q4) and [`client-portal.es.md`](./client-portal.es.md) updated (docs only). | — | — |
| P1 | Migration: enums, `projects` (with optional portal columns, D1), RLS and triggers (includes assignee validation, D2); domain `src/lib/domain/project.ts`; RLS tests (Admin/Seller/Viewer). | P0 | Medium (RLS) |
| P1b | **Dev role and members:** migration extending `app_role` and role CHECKs, `project_members`, `profiles.display_name` (D5); `AppRole`/`isAppRole`/signup trigger; `requireProjectWriter` helper; name editing in Settings; `project.member_*` events; Dev RLS tests (does not read `leads`, only own projects). | P1 | Medium-high (enum and RBAC change; manual migration) |
| P1c | **In-app management (D7a):** `Dev` in the Settings → Team selector and in `PATCH /api/team`; cleanup of memberships and assignments when leaving `Dev`; tests that only Admin changes roles (Seller/Viewer/Dev 403). | P1b | Low |
| P2 | Projects API + `project.*` audit; permissions with unit tests (Viewer 403). | P1 | Low |
| P3 | UI: "Proyectos" in the sidebar, list, create, and lead-page block; i18n. | P2 | Low |
| P3b | **Project members in the UI (D7b):** "Members" tab on the project page (and optional per-user "Projects" in Team); `PUT/DELETE /api/projects/:id/members/:userId` Admin only; `project.member_added/removed`. | P1b, P3 | Low |
| P4 | Issues migration and API (CRUD, `number`, `position`, `closed_at`), `issue.*` audit. | P2, P1b | Medium |
| P5 | "Issues" board: columns, cards, drag, filters and duplicate picker. | P4 | Medium |
| P6 | Issue detail: H1, description with emojis, properties, multiple assignees, label. | P4 | Medium |
| P7 | Sub-issues (`parent_issue_id`, validations, list in detail). | P6 | Low |
| P8 | Threaded comments (`parent_comment_id`), descending order, edit/delete, `comment.*` audit. | P6 | Low |
| P9 | Attachments: private bucket, Storage policies, upload and signed URL, `attachment.*`. | P6, P8 | Medium-high (first use of Storage) |
| P10 | E2E (Admin, Seller and Dev), accessibility polish, status-doc updates. | P5–P9 | Low |
| P11 | **Optional, future (D7c):** "Invite user" in Settings → Team (`inviteUserByEmail` or `generateLink` + Resend, Admin only), profile creation with chosen role and `team.user_invited`; review the default role of `handle_new_user()`. | P1c | Medium |

Ociel applies migrations by hand in production, as with the other features.

## 15. Future ideas (after v1)

Owner ideas, **not v1 and not committed**. Both depend on Projects/Issues v1 being in production (at least P1–P8). No code and no final design.

### 15.1 AI agent inside GDW

> **Dedicated spec:** the internal AI assistant (Beta, read-only, RAG with `pgvector`, internal MCP layer and guardrails) is specified in [`ai-assistant.md`](./ai-assistant.md) (ES: [`ai-assistant.es.md`](./ai-assistant.es.md)). This section keeps only the idea about projects and issues (triage, summaries, sub-issues); suggestions and actions on issues fall under that spec's Post-Beta.

- **Goal:** an assistant that works on projects and issues, in the spirit of Linear's agents: triage (suggest priority, label and assignees), summarise an issue or a long thread, and propose sub-issues.
- **Rough scope:** on-demand actions from the issue detail ("Summarise", "Propose sub-issues", "Suggest priority"). First **suggestions only** that the user accepts; automatic creation only in a later phase. Reuses the AI provider and model already configured in Settings and the `lead.ai_analyzed` pattern.
- **Security:**
  - The agent acts with the permissions of the invoking user (same role, same RLS); never with an open service role. A Viewer cannot trigger write actions.
  - AI keys stay server-side; prompts and responses are not stored in `audit_log` (model, success and counters only, as today).
  - Issue and comment content is untrusted data: prompt-injection risk; the agent does not follow instructions found in that text and sends no lead personal data beyond what is needed.
  - New events such as `issue.ai_suggested` / `issue.ai_applied`; the actor is the user, with `meta.agent = true`.
- **Dependencies on v1:** issues, sub-issues (P7), comments (P8), `issue.*`/`comment.*` audit, write API routes with domain validation.
- **Open questions:** is the agent its own assignable user ("GDW Agent") or just an action of the user? Which actions may apply without confirmation? Cost and usage limit per user per day? Are attachment contents sent or only text? Should an Admin's agent read projects of other leads?

### 15.2 GDW MCP server

> The read-only **internal** MCP layer (Beta) lives in [`ai-assistant.md`](./ai-assistant.md) §6.4. This external server (HTTP, Cursor/Claude) is deferred until revocable personal tokens exist and will reuse that tool registry.

- **Goal:** expose projects and issues to external AI agents (e.g. Cursor or Claude) via the Model Context Protocol.
- **Rough scope:** read tools (list projects, read issue, read comments) and write tools (create and update issue, change status, create comment). Initial version read-only; writes later. No binary attachments at first.
- **Security:**
  - Authentication via a revocable personal token tied to a user (inherited role: Admin, Seller or Viewer), with expiry and read or write scope; no shared keys.
  - Same RLS and role rules as the web API; a Seller only sees projects of their leads, a Viewer is read-only (403 `forbidden`).
  - Every write call is logged to `audit_log` with the same actions (`issue.created`, `comment.created`…) plus `meta.via = "mcp"` and the token id; reads at least by counter.
  - Rate limiting (the existing Upstash one), validation with the domain schemas, and no exposure of user emails or lead data beyond what the role already sees.
  - Content returned to the external agent may carry malicious instructions (injection); this is documented and scoped to issue text.
- **Dependencies on v1:** stable issues and comments API (P4, P8), audit, and an API-token model (none exists today: it would have to be added; the ingest routes use a different mechanism).
- **Open questions:** read-only first? Tokens per user or per integration? Remote (HTTP) server or local only? Is the lead record also exposed? Who can create and revoke tokens (Admin only?)? Retention of read logs?
