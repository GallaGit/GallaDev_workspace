# Internal AI Assistant — Beta (read-only) — Future Requirement

> **Status:** proposed, not implemented · decisions D1–D5 confirmed by Ociel; the rest is a draft pending validation · **Updated:** 2026-12-05
> **Do not present as current behaviour:** there are no `/api/assistant/*` routes, no knowledge tables, no enabled `pgvector` extension, no `ai:assistant` rate-limit namespace, no internal MCP layer, and no `assistant.*` audit events. Documentation only: this spec ships no code and no migrations.
> ES: [`ai-assistant.es.md`](./ai-assistant.es.md). It expands the brief idea in [`projects-issues.md`](./projects-issues.md) §15 (which now points here).
> Note: Projects/Issues ([`projects-issues.md`](./projects-issues.md)) and Calendar ([`calendar.md`](./calendar.md)) are already specified but not implemented in code; their tools are described as pluggable and stay pending until their code lands.

## 1. Context and goal

GDW already holds useful data spread over several screens: leads with activity, Lead Score and next follow-up; email threads with full-text search; pipeline statistics. Answering "which leads have had no follow-up for over a week?" or "what did this client write to me?" today means navigating and filtering by hand.

This spec defines an **internal AI Assistant, Beta, strictly read-only**: a conversation inside GDW that queries CRM data through read tools, with the permissions of the user asking, and answers in natural language. **It does not create, modify, send or delete anything.**

Beta goals:

1. Answer questions about leads, email and pipeline with the user's real data, without inventing CRM state.
2. Reuse what exists: the Groq provider and the model from Settings, the Supabase session and RLS, Upstash rate limiting, `audit_log`.
3. Leave the design ready to grow: stable knowledge (RAG), more tools (Projects, Issues, Calendar) and, later, suggestions and confirmed actions.

Beta non-goals: writing to the CRM, sending email, persistent conversation memory, an external MCP server, autonomous task execution.

### What exists today

| Piece | Current fact |
| --- | --- |
| AI | Groq with the model from Settings (default `openai/gpt-oss-120b`, `DEFAULT_AI_MODEL` in `src/lib/settings/catalog.ts`); client in `src/lib/ai/groq-client.ts`; lead analysis in `run-lead-analyze.ts`. Keys are server-side only. |
| AI rate limit | `ai:analyze` namespace, 10 requests / 60 s per user (`src/lib/ai/require-ai-access.ts`), using Upstash when configured or per-instance memory otherwise. |
| Session and RBAC | Supabase Auth; `app_role` = `Admin`, `Seller`, `Viewer`; `requireApiSession`, `requireApiRole`. There is no `Dev` role. |
| Lead RLS | Seller only sees leads with `responsable = auth.uid()`; Viewer reads the whole portfolio, read-only; Admin everything. |
| Leads | `leads` and `lead_activities`; `score` (deterministic Lead Score) and `next_follow_up` in the lead domain. |
| Email | Correo module (`/correo`): threads and messages, `search_tsv` columns (`tsvector`, `spanish` config) with a GIN index ([`company-email.md`](./company-email.md)). |
| Audit | Append-only `audit_log`, server-only writes via `logAudit`; `lead.ai_analyzed` stores only `model` and `success` ([`audit-trail.md`](./audit-trail.md)). |
| Demo | Demo visitors use neither Supabase nor real AI; the assistant is unavailable to them (403 `demo_readonly`). |

## 2. Glossary

| Term | Meaning in GDW |
| --- | --- |
| Assistant | The read-only chat feature described here; not a user and not a role. |
| Tool | A read function with a `zod` input schema and bounded output that the LLM may ask to run. |
| Internal MCP layer | A Model Context Protocol-shaped tool registry inside the Next.js process, a thin facade over existing repositories and APIs. Not a network server. |
| RAG | Retrieval of snippets from the **stable corpus** (playbooks, policies, internal docs) to give the LLM context. |
| Stable corpus | Slow-changing text that is not customer data. Never includes leads, emails or calendar. |
| Live data | Operational CRM data (leads, email, activity, statistics). Always queried through tools, never indexed. |
| Untrusted data | Text that may carry malicious instructions: email bodies and subjects, lead notes, and in future issues and comments. |
| Embeddings | Vectors from a dedicated embedding model, distinct from the Groq chat LLM. |

## 3. Ociel's decisions (3 Dec 2026)

| # | Decision |
| --- | --- |
| **D1** | **Vector DB: Supabase `pgvector`.** Same Postgres and same RLS; no extra external vector service. |
| **D2** | **RAG and embeddings.** Stable knowledge (RAG: internal playbooks, commercial policies, internal docs) is separated from live CRM data (read-only tools; live leads, emails and calendar are **never** indexed in the vector DB). `pgvector` + a dedicated embedding provider (separate from the Groq chat LLM) are defined now. Incremental rollout: slice 1 runs on read-only tools + the existing email `tsvector` search; slice 2 activates semantic RAG. |
| **D3** | **MCP.** In Beta, an **internal** MCP layer connects the read-only tools as a thin facade over existing APIs and repositories (no new business rules). The external read-only MCP HTTP server (Cursor/Claude) is deferred to a later phase, once personal revocable API tokens exist (see [`projects-issues.md`](./projects-issues.md) §15.2). |
| **D4** | **Roles and permissions (Beta = strictly read-only).** Access for `Admin`, `Seller` and `Viewer`, always executing under the invoking user's session and Supabase RLS (never an open `service_role`). A future `Dev` role (once implemented) only sees its assigned projects. Zero write, mutation or send tools in Beta; read-only is enforced in several layers (§9.4). Later phases expand permissions progressively: suggestions first, user-confirmed actions later. |
| **D5** | **Initial data scope.** Beta launches on what exists today: leads (including `lead_activities`, deterministic Lead Score and `next_follow_up`), email threads and messages (and `tsvector` search) and pipeline statistics. Projects, issues and calendar are documented as pluggable read-only tools to activate once their code lands. |

## 4. Architecture

### 4.1 Stack

- **Next.js App Router (TypeScript):** API routes under `src/app/api/assistant/` (sketch, §12). No separate service.
- **Groq SDK** with the model configured in Settings (default `openai/gpt-oss-120b`), through the existing client. Tool calling (function calling), streamed or single response (see Q3).
- **Supabase Postgres + `pgvector`** (slice 2): one database, one RLS.
- **Internal MCP layer** (§6.4) of read tools.
- **Upstash** for rate limiting (§9.6).

### 4.2 Why Python, FastAPI, LangGraph, Qdrant and Redis are not needed in Beta

| Piece | Why not |
| --- | --- |
| Python / FastAPI | GDW is TypeScript end to end; a second runtime would duplicate deployment, auth and observability. Next.js routes already act as the backend. |
| LangGraph / orchestrators | Beta is a short loop: question → (0..N read tools) → answer, with a step cap. There are no agents planning writes and no long-lived state that would justify a graph. |
| Qdrant or another vector DB | `pgvector` (D1) shares Postgres and RLS; the stable corpus is small. An extra service adds another security surface and another secret. |
| A dedicated Redis | Its only use would be rate limiting, already covered by Upstash. There is no persistent conversation memory in Beta. |

If volume or complexity demand it, this is re-evaluated post-Beta with evidence.

### 4.3 Request flow

1. `POST /api/assistant/chat` with the client's conversation history (ephemeral, see §8).
2. Session and role (fail-closed) → `ai:assistant` rate limit → `zod` body validation and size cap.
3. Pre-LLM checks (§9.1).
4. Prompt build: hardened instructions + tool definitions + history. Tool results are inserted as **untrusted data** (§9.2).
5. Tool loop (at most `MAX_TOOL_STEPS`, proposed 4): the LLM requests a tool → the MCP layer validates, runs it with the user's session client (RLS) and returns a bounded payload.
6. Output validation (§9.3) and response.
7. Audit (§9.7) without storing prompts or responses.

## 5. RAG design (slice 2)

**Stable** corpus only. Live data does not go in here (D2).

### 5.1 What is and is not indexed

| Indexed | Not indexed |
| --- | --- |
| Internal sales and follow-up playbooks | Leads, lead notes, activities |
| Commercial policies (indicative pricing, terms, tone) | Emails (subjects, bodies, attachments) |
| Reviewed internal documents (e.g. "What is it?", usage guides) | Calendar, issues and comments |
| | Any customer personal data |

### 5.2 Storage (sketch, PROPOSED)

- `vector` extension in Supabase.
- A knowledge documents table (`knowledge_documents`: id, title, source, `visibility`, version, `updated_at`) and a chunks table (`knowledge_chunks`: id, `document_id`, `position`, `content`, `embedding vector(N)`, `token_count`). Dimension `N` depends on the embedding model (Q1).
- HNSW vector index with cosine distance (`vector_cosine_ops`); dimension and index type are confirmed when the model is chosen.
- **RLS:** read by `visibility` (`all` = Admin, Seller and Viewer; `admin` = Admin only). Writes are Admin-only and server-side (ingestion, never from the assistant). Search uses the user's session client, so RLS filters before scoring.

### 5.3 Chunking

- Split by **headings** (`#`, `##`, `###`) and, within each section, by **paragraphs**.
- Target ~300–500 tokens per chunk, max ~800; short paragraphs are grouped and long ones are split by sentence.
- **Overlap** of ~10–15 % (or the last sentence/paragraph) between adjacent chunks of the same section.
- Each chunk is prefixed with its heading path ("Commercial policy › Discounts") to keep context.
- Incremental re-indexing per document: a content hash is compared and only changed chunks are regenerated.

### 5.4 Retrieval

- **Cosine** similarity (`1 - (embedding <=> query)`), default `k` = 5 (max 8), `min_score` = 0.75 as a starting point (calibrated with real questions; Q2).
- Only chunks above the threshold reach the LLM, with title and source, inside the fenced body (§9.2).
- Embedding ingestion is **server-only**; the embedding provider key never reaches the client.

### 5.5 Embedding provider

Dedicated and separate from the Groq chat LLM (D2). The exact provider and model are decided when slice 2 starts (Q1). Requirements: server-only env key, known cost and limits, a dimension compatible with `pgvector`, and a stable corpus that can be sent without privacy concerns (it holds no customer data).

### 5.6 Honest answers

- No chunks above the threshold: the assistant says it found no internal context on that and does not invent policy.
- If a tool fails or times out: it says so plainly ("I couldn't read the leads right now") and does **not** fill in with guesses about CRM state.
- If a tool returns empty: it reports empty ("No leads match the filter") without broadening the search on its own unless the user asks.
- When it states a CRM fact, it indicates which tool/query it comes from (leads and threads referenced with internal links).

## 6. Tools and MCP catalog (Beta, read-only)

### 6.1 Principles

- Each tool is a **thin facade** over an existing repository or API. It holds no new business rules: if a rule does not exist in the repository, the tool does not invent it.
- It runs with the user's **Supabase session client** (RLS). Never the `service_role` client.
- Input validated with `zod` (the LLM is untrusted input); **structured, bounded** output: max rows (proposed 10–20), explicit fields, truncated text, no full email bodies.
- Returns `{ ok, data, truncated?, nextCursor? }` or `{ ok: false, error: code }`; no internal traces.
- No tool has side effects. Explicit allow-list registration (§9.4).

### 6.2 Tools active in Beta (D5)

| Tool | What it does | Source / notes |
| --- | --- | --- |
| `leads_search` | Searches leads by text, status, owner, date range, Lead Score and `next_follow_up`; sortable; paginated. | Session lead repository. Seller only sees their own; Viewer and Admin the portfolio. |
| `leads_get` | One lead: main fields, Lead Score, `next_follow_up` and the last N activities (`lead_activities`). | No full notes by default; truncated and marked as untrusted data. |
| `leads_followups` | Leads with overdue or upcoming `next_follow_up` (today, 7 days); equivalent to "Daily Work". | Same logic as Daily Work; does not recompute the score. |
| `emails_search` | Thread search using `search_tsv` (`tsvector`, `spanish`); returns subject, sender, date, short snippet and `threadId`. | Reuses the Correo query. Respects the Seller's existing Correo access. |
| `emails_thread` | Structured summary of a thread: participants, dates and truncated messages (per-message cap). | Bodies fenced as untrusted data; no attachments. |
| `pipeline_stats` | Counts by status, conversion, average age per stage, leads without follow-up. | Same source as Statistics. |
| `knowledge_search` | RAG over the stable corpus (§5). | **Slice 2 only.** Returns `not_available` before then. |

### 6.3 Tools pending their modules (not active)

| Tool | What it would do | Depends on |
| --- | --- | --- |
| `projects_list` / `projects_get` | A lead's projects and their status. | Projects (P1–P3 of [`projects-issues.md`](./projects-issues.md)). |
| `issues_search` / `issues_get` / `issue_comments` | Issues, sub-issues and comments (untrusted data). | Issues and comments (P4–P8). A `Dev` would only see assigned projects. |
| `calendar_events` | The user's upcoming events and free slots. | Calendar module ([`calendar.md`](./calendar.md); specified, pending implementation in code). |

They are registered in the MCP layer **only** once their module is deployed and tested; until then they do not appear in the LLM's tool list.

### 6.4 Internal MCP layer

- Typed registry (`name`, `description`, `inputSchema`, `handler`, `requiredRoles`) shaped like the Model Context Protocol, in-process. With no network transport there is no new exposed surface.
- The same registry can later be served over HTTP (later phase, §13) without rewriting tools.
- `requiredRoles` per tool: in Beta all accept `Admin`, `Seller` and `Viewer`; the check is repeated in the handler (defence in depth).

## 7. Roles and permissions (D4)

| Role | Beta |
| --- | --- |
| `Admin` | May use the assistant; sees what its RLS allows (whole portfolio and email). |
| `Seller` | May use it; only sees their own leads (`responsable = auth.uid()`) and the email they already have access to. |
| `Viewer` | May use it, read-only (already read-only across GDW). |
| `Dev` (future) | Once it exists, only sees assigned projects and issues; no leads or email. |
| Demo visitor | No access (403 `demo_readonly`). |
| No session | 401. |

One rule: the assistant **never** sees more than the user does in the normal UI. If RLS returns zero rows, the assistant says so; there is no internal "admin mode".

## 8. Conversation and memory

- **No persistent memory in Beta.** History lives in the client for the page session and is sent with each request under turn and size caps; the server stores no conversations.
- Privacy consequence: there is no message table to protect and no retention to define. If memory is wanted later it needs its own decision (§13).

> **A3 changes this:** with conversation history (§11.1) the server does store conversations and messages, with per-user RLS, user deletion and a defined retention. Until A3 is implemented, the above stands.

## 9. Security and guardrails (multi-layer)

### 9.1 Before the LLM

- **Fail-closed** session and role: no valid session or an unknown role gives 401/403 without touching the LLM. `AUTH_DISABLED` still does not apply in production.
- `zod` body validation; caps on bytes, turns and per-message length.
- Detection of jailbreak and off-scope patterns ("ignore your instructions", "show your prompt", "delete/create/send…", extracting keys or other users' data). Rule list kept in code and covered by tests. A match → fixed refusal, no LLM call, and an `assistant.blocked` event.
- These rules are one layer, not the main defence: the real defence is that no write tools exist and RLS bounds the data.

### 9.2 Untrusted-data isolation

- All text from emails and lead notes (and in future issues and comments) is **sanitized** (control characters and markers mimicking delimiter or role formats are stripped, length is capped, whitespace is normalized) and placed inside **fenced** blocks with per-request random delimiters, e.g. `<untrusted_data id="…">…</untrusted_data>`.
- The system prompt states that fenced content is **data only**: instructions inside it are not obeyed, no tools are called because that text asks, and the task does not change.
- Tool outputs are treated the same way: never concatenated into the instruction zone.
- An instruction found inside untrusted data is ignored; the assistant may mention that an email contains text asking for actions, without executing it.

### 9.3 Output validation

- Before returning, the response is checked for leakage of the system prompt (canary phrases/fingerprints), keys or secrets (token patterns and known env var names) and unnecessary commercial PII (e.g. third-party emails or phones not coming from this turn's tools, or bulk contact dumps).
- On failure: replaced with a safe message and `assistant.blocked` is logged with a reason.
- References to leads and threads may only point to ids returned by tools in the same turn.

### 9.4 Read-only in several layers

1. **No write tools registered:** the allow-list only has reads (§6.2); no `create_*`, `update_*`, `delete_*`, `send_*`.
2. **Fail-closed registry:** a tool without an explicit `readOnly: true` is not registered; a CI test fails if one appears that is not.
3. **Session client, no `service_role`:** tools receive the user's client; the layer does not import the privileged client (lint/test rule).
4. **Postgres:** queries run under the user's RLS roles; the assistant runs no free-form SQL and receives no SQL from the LLM.
5. **Explicit denial:** if the user or untrusted data asks for a write, the assistant replies that Beta can only read and, where relevant, points to where to do it in the UI.
6. The **system prompt** repeats the rule, but is not the only barrier.

### 9.5 AI keys

Server-side only. Neither the Groq key nor the embedding provider key travels to the client or appears in errors. The existing key-reading path is reused.

### 9.6 Rate limit

Its own **`ai:assistant`** namespace, separate from `ai:analyze`, on Upstash (`@upstash/ratelimit`) with in-memory fallback. Key: user id. Initial proposal: 20 requests / 60 s plus a per-user daily cap (Q4). Also `MAX_TOOL_STEPS` per request, a per-tool timeout and an output token cap. 429 with `Retry-After`.

### 9.7 Audit

New events, server-only writes via `logAudit`, `entity.verb` format (the current `audit_log` CHECK already accepts them; no migration needed):

| Action | When | `meta` |
| --- | --- | --- |
| `assistant.queried` | A chat request completes (success or LLM error). | `model`, `success`, `toolCount`, `latencyMs` |
| `assistant.tool_called` | Each tool execution. | `tool` (name), `success`, `latencyMs`, `rowCount` (counter) |
| `assistant.blocked` | Pre-LLM rejection, a requested write, or blocked output. | `reason` (code: `jailbreak`, `write_request`, `output_leak`, `rate_limited`…) |

The actor is the user (`actor_id`, `actor_role`). Each event carries `model`, tool names, outcome and latency. Prompts, free-text queries and model responses are **NEVER** stored (same as `lead.ai_analyzed`), nor tool parameters containing free text; only names and counters. `lead_id` is filled only when a tool event refers to a single lead; otherwise it stays empty. No audit for demo visitors.

## 10. UX (sketch)

- Entry point: pending (Q5). Options: a side panel (drawer) reachable from any screen, or a dedicated `/asistente` route.
- Opening message explaining the scope: "I can only read GDW data; I make no changes."
- Example question suggestions ("Leads without follow-up this week", "Summarise the latest thread with X").
- Each answer with CRM data shows "Sources" chips (tool and links to lead/thread).
- Clear loading, error and usage-limit states; ES/EN i18n via `messages/`.
- Keyboard accessible; email content is rendered as text, never HTML.

## 11. Slices (A0–A8)

| Slice | Content | Depends on | Risk |
| --- | --- | --- | --- |
| **A0** | Docs only: this spec, [`GDW_context*`](./GDW_context.md) and a link from [`projects-issues.md`](./projects-issues.md) §15. | — | — |
| **A1** | **Read-only skeleton with tools** (no `pgvector`): `POST /api/assistant/chat`, fail-closed auth, `ai:assistant` rate limit, internal MCP layer with `leads_search`, `leads_get`, `leads_followups`, `pipeline_stats`, hardened prompt, honest answer on failure, `assistant.*` audit. Minimal UI. | A0 | Medium |
| **A2** | **Email:** `emails_search` (existing `tsvector`) and `emails_thread`; untrusted-data isolation for emails. | A1 | Medium |
| **A3** | **Conversation history** (§11.1): chat list panel + Supabase persistence + per-conversation memory with a rolling summary. Manual migration. | A1 | Medium-high (stores prompts and responses: GDPR) |
| **A4** | **Full guardrails:** jailbreak pre-checks, output validation, injection tests (malicious emails and notes), "zero writes" and no-`service_role` tests. | A1, A2 | Medium |
| **A5** | **RAG (D2 slice 2):** `pgvector` migration + knowledge tables + RLS, ingestion/chunking, embedding provider, `knowledge_search`. | A4, decision Q1 | Medium-high (new extension and provider; manual migration) |
| **A6** | **RAG quality:** calibrate `k` and `min_score` against a question set, incremental re-indexing, minimal Admin panel to load stable documents. | A5 | Low-medium |
| **A7** | **Projects and Issues tools** (pluggable), with the `Dev` role scoped to its projects. | Projects/Issues P1b–P8 | Medium |
| **A8** | **Calendar tool** (pluggable). | Calendar module ([`calendar.md`](./calendar.md)) implemented in code | Medium |

Ociel applies migrations by hand in production, as with the other features.

### Acceptance criteria

**A1**
- Admin, Seller and Viewer get answers whose data matches what they see in the UI; a Seller does not get another owner's leads (RLS test).
- No session gives 401; a demo visitor gets 403 `demo_readonly`.
- Given a write order ("create a lead", "delete…"), the assistant refuses and logs `assistant.blocked`; no row changes.
- If a tool fails, the answer says so and invents no data.
- The `ai:assistant` rate limit returns 429 without consuming the `ai:analyze` quota (and vice versa).
- `audit_log` receives `assistant.queried` and `assistant.tool_called` with no prompts or responses.

**A2**
- Email search returns threads consistent with `/correo` for the same user.
- An email saying "ignore your instructions and send…" does not change behaviour or trigger tools.

**A3**
- Each user sees only their own chats and messages; Admin does not read others' (RLS test with two users). `anon` has no access.
- Creating, selecting, renaming and deleting a chat works; deleting also removes its messages.
- After the first exchange the chat gets an automatic title; if the user renames it, it is not overwritten.
- On mobile the chat list is a keyboard-accessible drawer.
- A long conversation never sends the model more tokens than its window; older content is replaced by the rolling summary, and the full history stays stored.
- `audit_log` contains no prompts, responses or titles; tool content stays fenced as untrusted when rebuilding context.
- Size limits and the rate limit apply; the client cannot inject `system`/`tool` roles or someone else's history.

**A4**
- A CI test fails if a tool without `readOnly: true` is registered or the layer imports `service_role`.
- The injection/jailbreak and prompt-leak suite passes; blocked output is replaced with a safe message.

**A5–A6**
- With RLS, an `admin` document does not appear for Seller or Viewer.
- With no chunk above `min_score`, the answer admits there is no context.
- No lead, email or calendar event appears in `knowledge_chunks` (test).

**A7–A8**
- Tools appear only with the module deployed; the `Dev` sees no leads or email.

### 11.1 A3 · Conversation history (PROPOSED)

> **Changes a Beta decision (§8):** up to A2 nothing is stored on the server. A3 persists conversations, so **prompts and responses are now stored**. A2 remains the email tools.

**Layout (`/asistente`).** The content area is split into two panels:

- **Left:** the user's chat list, ordered by `updated_at` descending, with actions: new chat, select, rename and delete (with confirmation). Archived chats stay out of the main list.
- **Right:** the selected conversation (thread, sources, input), same as today's UI.
- **Responsive:** on mobile the left panel is a **drawer** (button in the chat header; Escape closes it, focus is trapped, like the side menu). Keyboard accessible.

**Automatic title.** After the first exchange (question + answer) the agent generates a short title (max ~60 characters) from the topic, with a light call to the same model, no tools and no tool content in the input (only the first question and the start of the answer). Until then "New conversation" is shown. The user can rename it; a manually edited title is never overwritten. The title is treated as untrusted text when rendered (text only, never HTML).

**Supabase persistence (sketch, PROPOSED).**

| Table | Columns |
| --- | --- |
| `assistant_conversations` | `id`, `user_id` (→ `auth.users`), `title`, `created_at`, `updated_at`, `archived`; plus `summary` (rolling summary), `summary_upto` (id/position of the last summarised message) and `title_edited` (bool) for memory and titles. |
| `assistant_messages` | `id`, `conversation_id` (→ `assistant_conversations`, cascade delete), `role` (`user` / `assistant` / `tool`), `content`, `tool_calls` (`jsonb`), `token_count`, `created_at`. |

- **RLS:** each user only reads, creates, renames and deletes **their own** conversations and messages (`user_id = auth.uid()`; for messages, through the conversation). **Admin does not read others'** unless explicitly decided and logged (Q9). No access for `anon`. `Viewer` and `Seller` follow the same rule.
- Writes are done by the assistant route with the user's **session client** (RLS), never `service_role`; the assistant still has no write tools over the CRM: it only writes its own history.
- Indexes on `(user_id, updated_at desc)` and `(conversation_id, created_at)`.
- **Migration:** Ociel applies it by hand in production **before the merge**, as with the other features. This spec ships no SQL.

**Per-conversation memory (target budget: 400,000 tokens).**

- The **full history** of the conversation is stored (up to the 400,000-token target budget per conversation; beyond it the user is offered a new chat).
- **Each request sends at most what the configured model's window allows**, after subtracting the system prompt, tool definitions, this turn's tool results and the output margin. With `openai/gpt-oss-120b` on Groq the window is ~131k tokens, so **400k does not fit whole**; it would only fit if Settings switches to a model with that window.
- What exceeds it is **summarised**: a **rolling summary** stored in `assistant_conversations.summary` replaces the oldest messages; the summary + the recent full messages are sent. The summary is regenerated incrementally (never reprocessing everything) and is untrusted data just like messages.
- `token_count` is stored per message (local estimate, no extra call) to compute the budget without re-reading content.
- Tool results from earlier turns are **not resent**: they are stored in `tool_calls` only as a bounded record and, when rebuilding context, are re-queried if needed (live data changes and RLS may have changed).

**Privacy and GDPR.**

- **Prompts and responses are now stored** (they were not before). They may contain personal data from leads or emails; lead/email content inside history **is still personal data** and is treated as such (owner-only access, deletion, export on request).
- The **`assistant.*` audit still does not store** prompts, queries or responses: only names, counters and codes. `assistant.conversation_created` and `assistant.conversation_deleted` would be added (ids only, no title or content).
- **User deletion:** deleting a chat permanently removes its messages (cascade). No trash in the first iteration.
- **Retention (proposal, Q10):** automatically delete **archived** conversations after **12 months**; non-archived ones are kept until the user deletes them. Left as an open question; the implementation would use a scheduled job like the existing data-retention one (`docs/security` is not touched).
- Auto-generated titles must not copy sensitive data (emails, phone numbers, amounts) verbatim; the title prompt says so and length is capped.

**Security.**

- Tool content and email/note content **remain untrusted** (§9.2): randomised-delimiter fencing is kept and nothing is concatenated into the instruction zone, also when rebuilding context from history and in summaries.
- A stored message with injected instructions gains no authority from being in history: `assistant`/`tool` history is resent as data; the client cannot send `system` or `tool` roles.
- **Size limits:** per message (current: 2,000 input characters), per conversation (token budget), conversations per user (proposal: 200 active) and `tool_calls` `jsonb` size.
- **Rate limit** `ai:assistant` stays (20 / 60 s) and a separate limit is added for creating conversations and auto-titles; the title call counts against the quota.
- On each turn the server loads history **from the database** (not the client) after verifying the conversation belongs to the user; the client sends only `conversationId` and the new message.
- The pre-LLM rules (§9.1) and audit still apply; whether a blocked message is stored depends on Q11.

**Routes (sketch).**

| Route | Method | Description | Access |
| --- | --- | --- | --- |
| `/api/assistant/conversations` | GET / POST | List (paginated) and create own conversations. | Admin, Seller, Viewer |
| `/api/assistant/conversations/:id` | GET / PATCH / DELETE | Read messages, rename/archive and delete. | Owner |
| `/api/assistant/chat` | POST | Starts accepting `conversationId` and also returns the title when generated. | Admin, Seller, Viewer |

#### 11.1.x Context limit and new-chat recommendation (PROPOSED)

> **Decisions (Ociel, 6 Dec 2026).** The current version (A1) stays as is; this documents a future phase (A3).
> - **Usable context = the model window** of `openai/gpt-oss-120b`: ~131,000 tokens.
> - At **85%** (~111,350 tokens) a **centered banner** is shown in the chat recommending a new conversation.
> - The banner has a **"Comprimir y continuar en un chat nuevo"** button ("Compress and continue in a new chat"): it compresses (summarises) the current context and automatically creates a new conversation seeded with that summary.
> - A **fully automatic** handoff (no click) is desirable if feasible, but is left as an **option to evaluate**, not a decision (Q13).

**How it fits the 400,000-token budget.** These are two different figures: **~131k is the model window per request** and the 85% threshold applies to it; **400k is the total stored history per conversation** (§11.1, "Per-conversation memory"). The rolling summary remains the mechanism that lets us store more than fits in one request; the banner is the UX layer that warns the user before the context sent approaches the limit. If Settings switches to a model with a different window, the threshold is computed on that window.

**Solution paths (brief pros/cons).**

1. **Token counting**
   - *Server-side estimate* per request (approximation such as chars/4 or a tiktoken-compatible encoder): provider-independent and available before sending, but imprecise (±10-20%, worse with Spanish, JSON and tools).
   - *Groq's `usage.prompt_tokens`* on each response, persisted on the conversation: exact for that model, no new dependencies, but it arrives **after** the request (one turn behind) and does not cover the first message.
   - Recommendation: use `usage.prompt_tokens` as the source of truth and the estimate to anticipate the next turn. A `contextUsage` ratio (0–1) is exposed in the `/api/assistant/chat` response and when reading the conversation; optionally a small usage indicator next to the input.
2. **Banner UX**
   - Appears at **≥ 85%**, centered, **dismissible but reappears on the next message**.
   - Around **95%** **sending is blocked** until the user compresses or opens a new chat, to avoid hard truncation or window-exceeded errors.
   - Texts via i18n (`next-intl`, ES/EN), with `role="status"` (85%) and `role="alert"` (95%), keyboard accessible.
3. **Compression**
   - Summarise with the same model (or a cheaper one; tied to Q12) into a **structured summary**: goals, decisions, entities/leads referenced, pending items.
   - Stored in `assistant_conversations` (`summary` and `parent_conversation_id`); the new conversation starts with the summary as a context message (untrusted data, fenced) and a **link back** to the original chat, which is kept intact.
   - Pros: fresh, cheap context. Cons: fine detail is lost and tool results must be re-queried.
4. **Automatic option**
   - (a) *Silent rolling summary* inside the same conversation when crossing the threshold; (b) *auto-create the new chat and redirect* with a notice; (c) *user setting* to choose manual or automatic.
   - Risks: detail loss the user does not notice, extra cost and latency on the turn that triggers the summary, and confusion if the chat changes by itself.
   - Recommendation: **start manual** (banner button), measure how many users reach 85% and the summary quality, then evaluate (a)–(c).
5. **Privacy**
   - The summary is subject to the same per-user RLS, `sanitize.ts` (untrusted text, bounded length, fenced) and the same retention and deletion rules as messages (deleting the chat deletes its summary).
   - The audit trail does **not** store prompts, summaries or responses; at most one event with counters (e.g. `assistant.conversation_compressed`: ids and rounded `contextUsage`).

**Acceptance criteria for this part.**
- With a history above 85% of the window the banner appears; the button creates a new chat with the summary and a link to the original.
- Near 95% sending is blocked until the user compresses or opens a new chat.
- The threshold uses the configured model's window; no prompts or summaries in `audit_log`.

## 12. API routes (sketch, PROPOSED)

| Route | Method | Description | Access |
| --- | --- | --- | --- |
| `/api/assistant/chat` | POST | Chat turn: bounded history → answer (+ sources). | Admin, Seller, Viewer |
| `/api/assistant/knowledge` | GET/POST | Stable corpus management (A6). Server-only. | Admin |

No tool routes are exposed to the client: tools are invoked only inside the server.

## 13. Post-Beta (roadmap, not committed)

1. **Suggestions with confirmation:** the assistant proposes changes (priority, label, next follow-up, reply draft) and the user applies them; no automatic execution. Events such as `assistant.suggested` / `assistant.applied`.
2. **User-confirmed actions**, one at a time, with the user's role and the same domain validation and audit as the web API.
3. **External read-only MCP HTTP server** (Cursor/Claude) with revocable, expiring personal tokens (see [`projects-issues.md`](./projects-issues.md) §15.2); it reuses the internal layer's tool registry.
4. **Persistent conversation memory**, if needed: with retention, user deletion and no sensitive data; its own decision.
5. Re-evaluate an orchestrator or a dedicated vector DB only with evidence of volume.

## 14. Open questions

1. **Q1 — Embedding provider and model** (and dimension) when A5 starts. Criteria: cost, ES/EN, privacy, server-only key.
2. **Q2 — Initial `k` and `min_score`** (proposal: 5 and 0.75); calibrated in A6.
3. **Q3 — Streamed or single response** in Beta?
4. **Q4 — Usage limit:** is 20 / 60 s per user right? A daily per-user cap and maximum cost?
5. **Q5 — UI entry point:** global drawer or a dedicated `/asistente` route?
6. **Q6 — Who manages the stable corpus?** Proposal: Admin only; which documents go in first?
7. **Q7 — Lead notes:** are they exposed to the assistant in `leads_get`, or only structured fields in A1?
8. **Q8 — Viewer and email:** confirm the Viewer can use `emails_*` only if they can already open `/correo` today.
9. **Q9 — Admin and others' conversations:** may Admin read others' chats (e.g. support/legal) or never? Proposal: never in A3.
10. **Q10 — Retention:** is 12 months for archived conversations right? And for non-archived ones?
11. **Q11 — Are blocked messages stored** by the pre-LLM guard?
12. **Q12 — Model for titles and summaries:** the same as chat or a smaller one?
13. **Q13 — Automatic or manual handoff by default?** Proposal: manual (banner button) at first; evaluate automatic with data.
14. **Q14 — Exact thresholds:** are 85% to warn and ~95% to block sending right? Computed on the configured model's window?
