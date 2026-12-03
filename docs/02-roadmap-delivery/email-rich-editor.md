# Correo Rich-Text Editor and Content Security — Future Phase

> **Status:** proposed, not implemented · requirements from Ociel; everything else is a draft pending validation · **Updated:** 2026-12-03
> **Do not present as current behavior:** today Correo composes **plain text** (with a per-mailbox text signature) and renders inbound HTML sanitized in a sandboxed iframe. There is no rich-text editor, no inline images, no HTML signatures, and no antivirus scan. Documentation only: this spec brings no code and no migrations.
> Spanish version: [`email-rich-editor.es.md`](./email-rich-editor.es.md). Base spec (implemented): [`company-email.md`](./company-email.md).

## 1. Context, goal and non-goals

The Correo module (`/correo`) is implemented (see [`company-email.md`](./company-email.md)). Its spec is closed, so this enhancement lives in its own file instead of extending it.

### What exists today

| Piece | Current fact |
| --- | --- |
| Compose / reply / forward | Plain-text body through Resend, Cc/Bcc, outbound attachments (`outbound-attachments*.ts`). |
| Signature | One text signature per mailbox (`email_mailbox_signatures`, max 2000 chars, Admin only), appended as a `-- ` block (`src/lib/email/signature.ts`). |
| Inbound HTML | Sanitized with `sanitize-html` on storage and again when served (`src/lib/email/sanitize-email-html.ts`), shown in a sandboxed iframe with no scripts; remote images are not loaded (`email-srcdoc.ts`). |
| Attachments | Inbound bytes persist to the private bucket `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`); 50 MB per file. **No malware scan.** |
| Audit | `email.received`, `email.replied`, `email.linked`, `email.archived` ([`audit-trail.md`](./audit-trail.md)). |

### Goal (future phase)

Let Admin and Seller write rich emails in Correo: formatting, colors, links, inline images and HTML signatures. Do it without opening XSS, CSS-injection, tracking or malware holes, in both directions (what we send and what we render).

### Non-goals

- No implementation in this PR: no code, no migrations, no new dependencies.
- No change to `docs/security` (any SEC finding or threat-model update happens when the work is taken up).
- No new roles, mailboxes or folders. No Spam folder.
- No full WYSIWYG parity with Gmail (tables editor, templates, mail merge, scheduled send).
- No loading of remote images from inbound mail by default (see section 4).
- No change to the inbound webhook contract or to Resend as the only transport.

## 2. Editor capabilities (proposed)

Editor engine: a headless editor such as **Tiptap** (ProseMirror) or Lexical, limited to the extensions below. The choice is Q1. The editor produces HTML; the server never trusts it (section 4).

| Area | Proposed v1 | Notes |
| --- | --- | --- |
| Formatting | Bold, italic, underline, strikethrough, headings (H1–H3), bullet and numbered lists, blockquote, line break, horizontal rule. | Each one maps to a tag in the sanitizer allowlist. No tables, no code blocks in v1. |
| Colors | Text color and background (highlight) from a **fixed palette** (about 12 values, including the GDW brand). | Stored as `style="color:#RRGGBB"` / `background-color:#RRGGBB`. No free color picker, no `rgb()`, `var()`, `url()` or named CSS. Server re-validates against the same palette. |
| Links | Toolbar + paste. Only `https:` and `mailto:` are accepted. | Reject `javascript:`, `data:`, `vbscript:`, `file:`, `http:` (auto-upgraded to `https:` only if the user confirms), protocol-relative URLs and URLs with control characters or embedded credentials. On output: `rel="noopener noreferrer nofollow"` and `target="_blank"`. Normalize with `new URL()` and compare the parsed protocol, never a regex on the raw string. |
| Inline images | Insert from file, drag and drop, or paste. Limits: JPEG, PNG, GIF, WebP only (**no SVG**); 5 MB per image; 10 inline images and 20 MB total per message. | Validated by magic bytes, re-encoded server-side (strips EXIF and active content) and scanned (section 5). See the delivery options below. |
| Signatures | Rich signature (formatting, links, one logo image) per mailbox (company) and per user (personal). | See section 6 for who edits what. Same sanitizer as the body. Appended server-side at send, never trusted from the client. |
| Plain-text part | Always generate a `text/plain` alternative from the sanitized HTML. | Better deliverability and accessibility; Resend accepts `html` + `text`. |

### Inline image delivery: three options

| Option | How | Pros | Cons |
| --- | --- | --- | --- |
| **A. Hosted URL** (Supabase Storage, public-read via a dedicated path or signed long-lived URL) | `<img src="https://…/storage/…">` | Simple; small email; works in all clients; easy to scan before publishing. | Public files; the image can be loaded by anyone with the link; URL must be unguessable; remote-image blocking in recipients' clients; broken if later deleted (retention). |
| **B. CID attachment** | `<img src="cid:logo">` + Resend `attachments[].content_id` | Self-contained; no public URL; retention is the mail's. | Bigger message; some clients show it as an attachment; Resend caps total size; each send re-reads the bytes. |
| **C. Hybrid** | Signature logo and brand images hosted (A); one-off pasted images as CID (B). | Best of both; logos are stable and cacheable. | Two code paths. |

Proposed: **C**, with a **private** bucket for uploads before send (`email-inline-images`, new, never public) and a **public-read** path only for approved signature logos. Q2 asks Ociel to confirm. Today only the private bucket `email-attachments` exists; no new bucket is created by this PR.

Stored model (sketch, not a migration): keep `body_html` (sanitized) and `body_text` on `email_messages` / `email_drafts`; add a message-to-asset table for inline images with `sha256`, `mime`, `size`, `scan_status`.

## 3. Compose flow (proposed)

1. The editor emits HTML. The client sanitizes it for the **preview** (same allowlist, via DOMPurify).
2. On send, `POST` sends the HTML to the server. The server sanitizes it again (authoritative), validates links, resolves inline images, appends the signature, builds the plain-text part, and only then calls Resend.
3. Drafts (`email_drafts`) store the **sanitized** HTML. Restoring a draft re-sanitizes.
4. A send is blocked while any referenced image or attachment has `scan_status` other than `clean` (section 5).

## 4. HTML sanitization strategy

Principle: **allowlist, in depth, at every boundary**. The client sanitizer is a convenience; the server one is the control.

| Boundary | Where | Library (proposed) |
| --- | --- | --- |
| Editor preview (client) | Browser, before rendering the preview | DOMPurify, strict config |
| Outbound, before Resend | Server, on `POST` of compose / reply / forward / draft save | `sanitize-html` (already in the repo, pinned to 2.17.5 because 2.17.6+ is ESM-only on Vercel) |
| Inbound, at storage | Server, webhook handling | `sanitize-html` (exists) |
| Inbound, when served | Server, before building the iframe `srcdoc` | `sanitize-html` (exists) |

Keeping `sanitize-html` on the server avoids a second server-side parser (DOMPurify needs jsdom there). Both client and server read **one shared allowlist definition** (tags, attributes, styles, palette) so they cannot drift. Q3 asks whether Ociel prefers a single library.

**Allowlist (outbound, from the editor).**

- Tags: `p, br, div, span, strong, b, em, i, u, s, h1–h3, ul, ol, li, blockquote, hr, a, img`.
- Attributes: `a[href, title, rel, target]`, `img[src, alt, width, height]`. Nothing else (no `id`, no `class`, no `data-*`, no `on*`).
- `style` only for `color` and `background-color` with palette values (and `text-align` if lists/headings need it). Any other property or value is dropped.
- Schemes: `href` → `https`, `mailto`; `img[src]` → `https` (own Storage host only) or `cid:`. `data:` URIs are dropped (they bloat the message and bypass scanning).

**Always stripped.** `script`, `style`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `meta`, `link`, `base`, `svg`, `math`, `video`, `audio`; every `on*` handler; `srcset`; `<!-- -->` conditional comments; CSS `expression()`, `url()`, `@import`, `behavior`, `position`, `-moz-binding`; HTML entities that decode to blocked schemes (the parser decodes first, then validates).

**Inbound HTML (rendered).** Keep the current rules (sandboxed iframe, no scripts, `sandbox` without `allow-scripts` and without `allow-same-origin`, a CSP `default-src 'none'` inside the `srcdoc`) and add:

- **Remote image privacy.** Remote `<img>` (tracking pixels, `http(s)` URLs in `img`, CSS `background`) stay blocked by default, shown as a "Load images" banner. Loading is a per-message user action (not per sender in v1). Optional later: proxy through our server so the sender sees neither IP nor user-agent (adds a fetch surface and SSRF concerns; out of v1).
- `a[href]` rewritten with `rel="noopener noreferrer nofollow"` and `target="_blank"`; unsafe schemes dropped.
- Strip `<meta http-equiv=refresh>`, `<base>`, form actions.
- Cap HTML size (existing `MAX_EMAIL_BODY_CHARS`) and nesting depth to avoid parser DoS.

**Outbound privacy.** GDW itself adds **no** tracking pixel and no link rewriting. Resend open/click tracking stays off for Correo.

**Testing (when implemented).** A shared XSS corpus (OWASP cheat sheet, mXSS payloads, nested/obfuscated schemes, CSS injection) run against client and server sanitizers; a test that fails if the two allowlists differ; the existing `vitest.sanitize.config.mts` is the natural place.

## 5. Antivirus / malware scanning

**Scope.** (a) Images uploaded to the editor, (b) outbound attachments, (c) inbound attachments that are persisted to Storage. Today none is scanned.

### Always (no scanner needed)

- Extension and `Content-Type` are not trusted: detect the type by **magic bytes** (e.g. `file-type`) and require it to match an allowlist per use (images: JPEG/PNG/GIF/WebP).
- Images are decoded and **re-encoded** (e.g. `sharp`) to drop EXIF, polyglots and embedded payloads.
- Block executables and risky containers by default for outbound (`.exe`, `.js`, `.vbs`, `.scr`, `.bat`, `.msi`, `.jar`, `.iso`, macro-enabled Office); inbound ones are stored but never previewed and always downloaded (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).
- Size caps (images 5 MB; files keep the current 50 MB).

### Scanner options

| Option | How it fits GDW (Vercel + Supabase) | Pros | Cons |
| --- | --- | --- | --- |
| **ClamAV sidecar / worker** (small container on Fly.io, Railway or a VPS; `clamd` over HTTP/TCP) | A Vercel route (or Supabase Database Webhook / Storage event) calls the worker with a signed URL; worker returns a verdict. | Files never leave our infrastructure; no per-scan cost; open source. | We operate it (signature updates via `freshclam`, memory ~1–2 GB, uptime); Vercel functions cannot host `clamd`; weaker on novel/Office-macro threats. |
| **VirusTotal API** | Server uploads or looks up by SHA-256. | Many engines; hash lookup is instant and does not upload. | Public-sharing terms: uploaded files become visible to the community (privacy risk for client documents); free tier is rate-limited and not for commercial use; paid tier needed. |
| **Cloudmersive Virus Scan API** | HTTPS call with file bytes. | Simple, no infra, documented size limits, no retention in their policy for the API. | Per-call cost; files leave our infra; 3rd-party DPA needed. |
| **MetaDefender Cloud (OPSWAT)** | HTTPS API, multi-engine, optional deep CDR. | Multi-engine; sanitization (CDR) available. | Cost and rate limits; files leave our infra. |
| **Cloudflare (R2 + Workers / Gateway)** | Move uploads/attachments to R2 and scan in a Worker or via a Cloudflare security product. | Fits the existing Cloudflare DNS; edge pipeline. | Adds a second storage provider (the repo uses Supabase Storage); malware scanning products depend on plan; migration cost. |

Trade-off summary: for a small team the **lowest-regret v1** is **magic-byte validation + re-encoding + hash lookup (VirusTotal hash-only or Cloudmersive)** on a **quarantine** flow; ClamAV is the privacy-first upgrade if volume or confidentiality rises. Never upload client documents to a service that publishes them. Q4 asks Ociel to choose.

### Quarantine / asynchronous scan flow

1. Upload (or inbound persist) writes to a **quarantine** path/bucket (private) with `scan_status = pending`.
2. A scan job (Vercel Cron / queue / Supabase webhook; idempotent on `sha256`) updates `scan_status` to `clean`, `infected` or `error`.
3. Only `clean` files are moved/exposed: eligible for send, inline use, or download. `pending` blocks send ("Scanning…"). `infected` is deleted or kept in quarantine, flagged in the UI, and audited. `error` after N retries is treated as blocked and visible to an Admin.
4. Inbound: the message is stored immediately; its attachments show "Scanning…" and the download endpoint (`GET /api/email/attachments/[id]`) refuses anything not `clean`. Signed URLs from Resend are fetched, scanned, then persisted; the existing retention cron also purges quarantined files.
5. Fail closed: if the scanner is down, attachments stay `pending`; the mail itself is never lost.
6. Signature logos are scanned once, on upload.

## 6. RBAC and audit alignment

Correo access stays Admin and Seller (`requireCorreoAccess`, RLS); Viewer and the visitor demo have none. Proposed matrix:

| Action | Admin | Seller | Viewer / demo |
| --- | --- | --- | --- |
| Compose / reply / forward with rich text and images | Yes | Yes | No |
| Edit **company** (per-mailbox) signature | Yes | No | No |
| Edit **own personal** signature | Yes | Yes | No |
| Edit another user's personal signature | Yes (support) | No | No |
| Choose which signature applies to a send | Yes | Yes (company or own) | No |
| Delete a quarantined/infected file, re-run a scan | Yes | No | No |
| Change allowlist, palette or scanner settings | Yes (via code/config) | No | No |

Company signatures live with the mailbox (extends `email_mailbox_signatures`); personal ones are keyed by `user_id` and RLS-limited to the owner and Admin (Q5 asks whether Seller may use `ociel@` with the company signature). Names shown follow D4 of the Projects spec (display name, never email).

**Audit** (append-only `audit_log`, `entity.verb`; metadata only, **never** bodies, HTML, signature text or addresses beyond what exists today):

| Event | When | `meta` (no content) |
| --- | --- | --- |
| `email.signature_updated` | Company or personal signature saved | `scope` (`company`/`personal`), `mailbox` or `userId`, changed fields |
| `email.attachment_scanned` | Scan completed (by the system, null `actor_id`) | `attachmentId`, `verdict`, `engine`, `sha256` |
| `email.attachment_blocked` | Infected/blocked upload, send or download refused | `reason` (`infected`, `type_mismatch`, `too_large`, `pending`), size |
| `email.content_sanitized` | Sanitizer changed the outbound HTML materially (optional) | counts of stripped tags/attributes, never the content |
| `email.replied` / compose | Existing; add `meta.rich: true`, inline image count | |

Retention and the existing "Seller sees 'You' / 'Someone else'" masking rules in audit stay as they are.

## 7. Risks

- **Sanitizer drift** between client, server and the stored historical HTML. Mitigated by a shared allowlist and corpus tests; re-sanitize on read.
- **mXSS / parser differentials.** Always sanitize with the same parser that produced the final output; never re-serialize after sanitizing.
- **Tracking and privacy.** Hosted images (option A) are fetched by recipients' clients and can be abused as a cheap tracker; keep URLs unguessable, no per-recipient parameters.
- **Deliverability.** Heavy HTML and images can raise spam scores. Keep the plain-text part, small messages, and an unsubscribe-free transactional tone.
- **Scanner cost / availability** and third-party privacy of client documents (section 5).
- **Storage growth.** Inline images and quarantined files need retention (extend the retention cron).
- **Resend limits.** Total message size and attachment limits apply; verify at implementation.

## 8. Slicing (proposed)

| Slice | Scope | Depends on |
| --- | --- | --- |
| **E0** | Docs only (this spec). | — |
| **E1** | Shared sanitization allowlist + XSS corpus tests; harden inbound render (CSP in `srcdoc`, "Load images" banner, link rewrite). No UI change in compose. | — |
| **E2** | Rich-text editor (bold/italic/lists/headings/links, palette colors), outbound server sanitize + plain-text part, drafts store sanitized HTML. | E1 |
| **E3** | Magic-byte validation + re-encoding for uploads; quarantine bucket and `scan_status`; first scanner integration; block send/download until `clean`. | Q4 |
| **E4** | Inline images (hosted/CID per Q2), limits, scan integration. | E2, E3 |
| **E5** | Rich signatures (company + personal), RBAC, audit events. | E2, E3 (logo) |
| **E6** | Optional: image proxy for inbound remote images, per-sender "always load", Admin scan dashboard. | E1–E5 |

Each slice is a small PR with tests, and any migration is applied by hand before deploy (repo convention).

## 9. Acceptance criteria (when implemented)

1. Outbound HTML containing `<script>`, `on*` handlers, `javascript:`/`data:` links, `iframe`, or CSS `url()`/`expression()` is stripped server-side even if the client sent it.
2. Colors outside the palette are dropped. Links accept only `https:` and `mailto:`.
3. Inbound HTML renders without scripts, without remote images by default, and links open with `noopener noreferrer nofollow`.
4. A file whose bytes do not match its declared type is rejected. An EICAR test file is marked `infected`, cannot be sent or downloaded, and produces `email.attachment_blocked`.
5. A send with a `pending` image/attachment is blocked and says why; an inbound attachment is not downloadable until `clean`.
6. Seller cannot edit the company signature; Viewer and the demo cannot reach any of this. Every signature change and scan verdict is audited without content.
7. Existing plain-text compose, drafts and signature behavior keep working (backward compatible for stored plain-text messages).

## 10. Open questions for Ociel

1. **Editor engine (Q1).** Tiptap (recommended: headless, ProseMirror, good paste handling) vs Lexical vs a minimal contenteditable. Any bundle-size or license constraint?
2. **Inline image delivery (Q2).** Hosted URL (A), CID (B) or hybrid (C, proposed)? Are public-read signature logos acceptable?
3. **Sanitizer library (Q3).** Keep `sanitize-html` server-side + DOMPurify client (proposed), or `sanitize-html` only (no live-parity preview)?
4. **Scanner (Q4).** ClamAV worker (self-hosted), Cloudmersive/MetaDefender API, or hash-lookup only for v1? Is it acceptable that client files leave our infrastructure for an API scan? Budget ceiling?
5. **Signatures and RBAC (Q5).** May Seller edit their personal signature and use the company one on `hola@` and `ociel@`? Should `ociel@` have a signature only Ociel can change?

Until answered: no work starts; the current plain-text compose and the sanitized inbound view stay as they are.
