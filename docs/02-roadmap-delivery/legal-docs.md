# Automated Legal Documentation Package — Future Requirement

> **Status:** proposed, not implemented · requirements from Ociel; everything else (including the origin → document mapping) is a draft pending validation · **Updated:** 2026-12-04
> **Do not present as current behavior:** there is no legal-package table, no `legal-documents` bucket, no `/api/legal/*` route, no PDF generation and no fiscal fields on leads. Documentation only: this spec brings no code and no migrations.
> **Not legal advice.** This spec defines a **system**. It contains no legal text. Template contents must be reviewed by Ociel's legal department agent before any use (section 11).
> Spanish version: [`legal-docs.es.md`](./legal-docs.es.md).

## 1. Context and goal

When a lead becomes a client, Ociel (a Spanish autónomo programmer based in Valencia) must hand over a set of legal and fiscal documents. Doing it by hand is slow and easy to forget. The goal is a **documentation package** that GDW proposes, Ociel approves, GDW generates as PDFs, and Ociel reviews and sends from Correo.

Principle: **human in the loop at every outward step.** GDW prepares; Ociel decides, signs and sends.

### What exists today

| Piece | Current fact |
| --- | --- |
| Lead status | `LEAD_STATUSES` in `src/lib/domain/lead.ts` includes `Cliente` (legacy `Contratado` maps to it). Changes go through `PATCH /api/leads/:id` and audit as `lead.status_changed`. |
| Lead origin | Column `leads.source` (`text`, nullable, created in `20260913152449_init_leads.sql`; `Lead.source: string \| null`). It is free text, not an enum and has no check constraint. |
| Landing ingest | `POST /api/ingest/lead` sets `source = "web-galladev"` (`INGEST_SOURCE` in `src/lib/ingest/validate-ingest.ts`). Other channels (manual entry, imports, email, referral, freelance platforms) have whatever the user typed, or null. |
| Fiscal data | None. Leads have `companyName`, `address`, `postalCode`, `city`, `province`, `email`, `phone`, but no NIF/CIF/VAT, client type or country. |
| Email | Correo (`/correo`, Resend) with drafts (`email_drafts`) and private attachments bucket `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`). See [`company-email.md`](./company-email.md). |
| Audit | `public.audit_log`, names `entity.verb`, server-only writes through `logAudit`, `lead_id` so a Seller sees events of their leads. See [`audit-trail.md`](./audit-trail.md). |
| Roles | `public.app_role`: `Admin`, `Seller`, `Viewer`. |

### Non-goals (v1)

- No code, migrations or dependencies in this PR; no change to `docs/security`.
- No legal text in this spec and no automatic legal interpretation.
- No electronic signature integration in v1 (section 8).
- No automatic sending of anything, ever (section 7).
- No client-facing portal delivery (see [`client-portal.es.md`](./client-portal.es.md)); may be a later channel.

## 2. Glossary

| Term | Meaning |
| --- | --- |
| **Package** | The set of documents proposed for one lead when it becomes a client. One lead can have several packages over time (e.g. a new engagement). |
| **Document type** | One of the document kinds below. |
| **Template** | A versioned Markdown/HTML source for a document type and language. |
| **Approval** | The explicit Admin action authorizing generation. |
| **Origin** | `leads.source`: `web-galladev` (landing) or anything else (section 4). |

## 3. Trigger and human-in-the-loop gate

1. A lead moves to `Cliente` (existing flow). This **only proposes** a package: GDW creates a package in state `proposed`, computes the suggested document set (section 4) and shows a banner on the lead. Nothing is generated, stored or sent.
2. If required fiscal data is missing (section 5), the package stays `proposed` with a "missing data" checklist.
3. An **Admin** (Ociel) reviews the proposal, can adjust the document set, and presses **Approve**. Only then is generation enabled.
4. Approval is a separate explicit action (`POST`, Admin only, CSRF and rate limit like other mutations). Changing status to `Cliente` never approves; approving never changes the lead status.
5. If the lead leaves `Cliente` before approval, the package is `cancelled`. After approval, leaving `Cliente` does not delete generated documents.

State machine (proposed):

`proposed` → `approved` → `generated` → `drafted` (in Correo) → `sent` (marked by Ociel) · `cancelled` from `proposed`/`approved`.

### Audit (no content)

Every step is recorded in `audit_log` with `entity = legal_package` (or `legal_document`), `entity_id` and `lead_id`. Names follow `entidad.verbo`. **Never** stored: document content, NIF/CIF/VAT, addresses or email bodies; only ids, document types, template versions, counts and state.

| Action | When | Diff / `meta` |
| --- | --- | --- |
| `legal.package_proposed` | Lead reaches `Cliente` and a package is created (actor = the user who changed status) | `meta`: `documents` (types), `matrixVersion`, `missingFields` (names only) |
| `legal.package_updated` | Document set or fiscal data changed before approval | field names only |
| `legal.package_approved` | Admin approves | `meta`: `documents` (types) |
| `legal.package_cancelled` | Lead left `Cliente` before approval, or Admin cancels | `meta.reason` |
| `legal.document_generated` | A PDF is generated | `meta`: `type`, `templateVersion`, `sha256`, `size` |
| `legal.document_regenerated` | Regenerated after data/template change | same, plus `supersedes` (document id) |
| `legal.document_downloaded` | Admin downloads (signed URL issued) | `meta`: `type` |
| `legal.draft_created` | Correo draft created with the documents | `meta`: `draftId`, document count |
| `legal.document_sent` | Ociel marks the package as sent after sending from Correo | `meta`: `messageId`, document count |
| `legal.document_signed` | Ociel uploads the signed PDF (section 8) | `meta`: `type`, `sha256` |

The audit action format check already accepts `entity.verb`; no change is expected there.

## 4. Document set by origin and client type

### Candidate documents

| Id | Document | Notes |
| --- | --- | --- |
| **(a)** | Data-processing information (RGPD / tratamiento de datos) | Content defined by the legal agent. |
| **(b)** | Invoicing information (datos de facturación) | Uses the client's fiscal data (section 5). |
| **(c)** | IRPF withholding information | Known fact: Ociel, as a new professional, may apply the **reduced 7% rate for 2026–2028**, and it must be **communicated in writing** to Spanish business and autónomo clients. Applies only when the client withholds. |
| **(d)** | (c) only, plus (b) | A named combination, not a new document. |

Known facts used by this spec, and nothing more: the 7% reduced rate for a new professional in 2026–2028, communicated in writing to Spanish business and autónomo clients; no withholding for private individuals or foreign clients. Exact wording, legal basis and conditions are for the legal agent (section 11).

### Decision matrix — PROPOSED, to be confirmed by Ociel

Ociel did **not** specify the mapping. The table is a proposal. **It is not a rule of the system until confirmed (Q1).**

Rows: origin × client type. Columns: documents. "Withholding" = Spanish company or autónomo (IRPF applies); "No withholding" = private individual or foreign client.

| Origin | Client type | (a) RGPD info | (b) Invoicing | (c) IRPF 7% | Proposed set |
| --- | --- | --- | --- | --- | --- |
| Landing (`web-galladev`) | Spanish company / autónomo (withholding) | Reduced or none (hypothesis H1) | Yes | Yes | **(d)** = (b) + (c); (a) per Q2 |
| Landing (`web-galladev`) | Private individual (no withholding) | Reduced or none (H1) | Yes | No | (b); (a) per Q2 |
| Landing (`web-galladev`) | Foreign client (no withholding) | Reduced or none (H1) | Yes | No | (b); (a) per Q2 |
| Other channel (manual, email, referral, freelance platform…) | Spanish company / autónomo (withholding) | Full | Yes | Yes | (a) + (b) + (c) |
| Other channel | Private individual (no withholding) | Full | Yes | No | (a) + (b) |
| Other channel | Foreign client (no withholding) | Full | Yes | No | (a) + (b) |

**Hypothesis H1 (proposal only, not a fact):** a landing lead already accepted the privacy policy on the galladev.com form, so it might need less RGPD information; other channels would need the full data-processing information. Whether the form acceptance is enough, and what "reduced" means, is for Ociel and the legal agent (Q2). Until confirmed, the safe default is to **propose (a) in all rows** and let Ociel deselect it.

Rules around the matrix:

- The matrix is **data** (a versioned config with `matrixVersion`), not hard-coded. Ociel can override the set per package before approval; the override is audited (`legal.package_updated`).
- Origin is read from `leads.source`. `web-galladev` is the only landing value today. A null or unknown `source` counts as "other channel" (full set). A normalized origin enum is a possible future improvement (Q3).
- "Spanish" is decided by `country = ES` plus client type; the system never infers it from the VAT format.
- Foreign clients (including EU) with no withholding may have other invoicing needs (VAT treatment, intra-community operations). This spec does **not** cover them; flagged for the legal agent (Q5).

## 5. Required client fiscal data

Needed before generation. Missing data blocks approval ("generate" stays disabled; the proposal lists what is missing).

| Field | Meaning | Required |
| --- | --- | --- |
| Legal name | Razón social, or full name for an individual | Yes |
| NIF / CIF / VAT | Tax id (NIF/NIE/CIF for Spain; VAT number for foreign) | Yes |
| Fiscal address | Street, postal code, city, province/region | Yes |
| Client type | `company`, `autonomo`, `individual` (extensible) | Yes |
| Country | ISO 3166-1 alpha-2 (`ES`, `FR`…) | Yes |

Today `leads` has `companyName`, `address`, `postalCode`, `city`, `province` (commercial data, often from scraping). They are **not** assumed to be fiscal data: the fiscal fields are entered or confirmed explicitly.

### Where to store it (PROPOSED, future migration)

Option A (proposed): a **separate table** `client_fiscal_data`, one row per lead (`lead_id` unique, FK), with the five fields plus `updated_by`, `updated_at`. Reasons: sensitive data is isolated, RLS can be stricter than on `leads` (the whole `leads` row is readable by all roles), and the `leads` list queries do not carry it.

Option B: columns on `leads`. Simpler but exposes fiscal data to every role that can read the lead and inflates exports and the AI assistant's reach.

Q4 asks Ociel. Either way:

- **This is a future migration.** It is not part of this PR, and any migration is applied by hand before deploy (repo convention).
- Client type is an enum or a check-constrained text; NIF/CIF/VAT format validation is advisory (warn, do not block).
- Fiscal data is **excluded** from audit diffs (field names only), from AI assistant tools, from lead exports and from logs.
- Retention follows the existing data-retention rules; Q9.

## 6. Generation

- **Templates:** versioned, in Markdown or HTML with placeholders (`{{legalName}}`, `{{taxId}}`…), per document type and language (ES first, EN optional). A template has `id`, `type`, `language`, `version`, `status` (`draft`, `approved`), `approved_by_legal`. Only `approved_by_legal` templates can be used (section 11).
- **Rendering:** server-side HTML → PDF. The renderer (headless Chromium, `@react-pdf`, a PDF service…) is Q6; it must run in the Vercel runtime or an external worker. Placeholders are escaped; no remote resources are fetched while rendering (SSRF).
- **Storage:** Supabase Storage, new **private** bucket (proposed name `legal-documents`, env var like `LEGAL_DOCUMENTS_BUCKET`), never public. Path `leads/{leadId}/{packageId}/{type}-v{templateVersion}.pdf`. Access only through server-issued short-lived signed URLs after an RBAC check. RLS on `storage.objects` for the bucket denies everyone except the service role (same posture as `email-attachments`).
- **Link to the lead:** each generated document is a row in a table (proposed `legal_documents`: `id`, `package_id`, `lead_id`, `type`, `template_id`, `template_version`, `storage_path`, `sha256`, `size`, `created_by`, `created_at`, `supersedes`). Package table (proposed `legal_packages`): `id`, `lead_id`, `status`, `matrix_version`, `document_types`, `proposed_by`, `approved_by`, `approved_at`, timestamps. Both tables RLS-protected, sketch only, **not** a migration.
- **Immutability:** a generated PDF is never edited. A change produces a new document that `supersedes` the old one; the old one remains for traceability.
- **Idempotency:** generating the same package twice does not duplicate documents unless data or template version changed.

## 7. Delivery (Correo, no auto-send)

1. After generation, Admin presses **Prepare email**. GDW creates a **draft** in Correo (`email_drafts`, Resend mailbox), addressed to the client's email, with the PDFs attached and a subject/body from a template (also reviewed by the legal agent).
2. Ociel opens the draft in `/correo`, edits as needed and **sends it manually**. GDW never calls Resend's send for a legal package on its own, and there is no scheduler, retry-send or bulk send.
3. After sending, the package moves to `sent` when Ociel confirms ("Mark as sent", or a link from the sent message). Linking uses the existing thread/lead link.
4. Attachments are copied to the draft's attachment mechanism (`outbound-attachments*`) and respect its size limits (50 MB per file today). If antivirus scanning from [`email-rich-editor.md`](./email-rich-editor.md) lands, the same rules apply.
5. The draft never contains fiscal data in the audit log, only ids.

## 8. Signature (out of app for v1)

For v1 the signature is an **out-of-app step**: Ociel downloads the PDF, signs it with **AutoFirma** and his **digital certificate** on his machine, then attaches the signed PDF to the draft (or uploads it to the package as `legal.document_signed`). GDW does not hold his certificate or private key and does not sign.

Possible future phase (not committed): integration with a signing flow (AutoFirma protocol, a qualified trust service provider, or client-side signing), client counter-signature, and signature validation. It needs its own spec and a legal review (Q7).

## 9. RBAC

| Action | Admin | Seller | Viewer |
| --- | --- | --- | --- |
| See package **status** on the lead (proposed/approved/generated/sent, document types) | Yes | Only for their leads | Yes (read-only, as they read the portfolio) |
| See documents or fiscal data (PDFs, NIF/CIF/VAT, address) | Yes | **No** (proposed; Q8) | **No** (proposed; Q8) |
| Edit fiscal data | Yes | No (proposed; Q8) | No |
| Adjust document set | Yes | No | No |
| **Approve** | **Yes** | No | No |
| Generate, prepare draft, **send**, upload signed copy | **Yes** | No | No |

Rules:

- Enforcement is server-side (route handlers and RLS), not UI-only. The status endpoint returns state and document **types** only, never fiscal fields or storage paths, for non-Admin.
- The Admin check follows the existing pattern for Admin-only mutations (`profiles.role` with the `session_epoch` check); Dev or other roles proposed elsewhere get no access.
- The demo account gets no access.
- Audit visibility follows the existing masking rules.

## 10. Risks

- **Legal correctness.** A wrong or outdated template is Ociel's liability. Mitigation: legal-agent review gate, template versions, no auto-send.
- **Sensitive data exposure.** Fiscal data in a table readable by all roles, logs, audit, AI assistant or exports. Mitigation: separate table, RLS, exclusions in section 5, private bucket.
- **Wrong set proposed.** The matrix is a hypothesis. Mitigation: it is config, overridable, and nothing is sent without review.
- **Stale data.** Fiscal data edited after generation. Mitigation: documents are immutable; regenerate creates a superseding version.
- **Status flapping.** Moving `Cliente` → other → `Cliente` could duplicate packages. Mitigation: at most one open package per lead.
- **PDF rendering as attack surface** (SSRF, HTML injection from lead data). Mitigation: escape placeholders, no network at render time.
- **Retention.** Fiscal documents may need to be kept for tax purposes while the personal-data retention cron purges lead data; the interaction is Q9.

## 11. Legal disclaimer and review gate

- This spec defines the **system**, not legal advice.
- The only legal facts it uses are those stated in section 4. It does not draft clauses, cite articles or interpret rules.
- **Every template** (documents, the email subject/body and any text shown to the client) must be reviewed and approved by **Ociel's legal department agent** before it is marked usable. The system enforces this with a template status; an unreviewed template cannot generate a document.
- The decision matrix is also subject to that review.

## 12. Slicing (proposed)

Each slice is a small PR with tests; every migration is applied by hand before deploy.

| Slice | Scope | Depends on | Acceptance criteria |
| --- | --- | --- | --- |
| **L0** | Docs only (this spec and the link in `GDW_context`). | — | Spec reviewed by Ociel; Q1–Q9 answered or consciously deferred; no code or migration in the PR. |
| **L1** | Fiscal data: migration (table or columns per Q4), domain type, validation, edit UI on the lead (Admin), audit by field names, exclusion from exports/AI. | L0, Q4 | Admin saves the five fields; non-Admin cannot read or write them (API and RLS tests); audit shows field names, never values; invalid country or empty required field is rejected. |
| **L2** | Packages: `legal_packages`, state machine, proposal on `Cliente`, decision matrix as versioned config, banner/status on the lead, `legal.package_proposed/updated/cancelled`. | L1 | Moving a lead to `Cliente` creates one `proposed` package with the set from the matrix (origin from `leads.source`, client type from L1); no document is created or sent; a second transition does not duplicate it; leaving `Cliente` cancels an unapproved package; Seller/Viewer see status only. |
| **L3** | Approval gate: Admin-only approve endpoint, missing-data checklist, `legal.package_approved`. | L2 | Non-Admin gets 403; approval blocked while required data is missing; no endpoint can generate from `proposed`; audit entry has no content. |
| **L4** | Templates and generation: versioned templates with `approved_by_legal`, PDF rendering, private bucket + RLS, `legal_documents`, signed-URL download, `legal.document_generated/regenerated/downloaded`. | L3, Q6, legal review | Unreviewed template refuses to generate; PDF stored privately and linked to the lead; downloads only via short-lived signed URL for Admin; `sha256` recorded; regeneration supersedes, never overwrites; bucket not publicly readable (test). |
| **L5** | Correo delivery: "Prepare email" creates a draft with attachments; "Mark as sent"; `legal.draft_created`, `legal.document_sent`. | L4 | No send happens without Ociel pressing Send in Correo (test that no code path calls Resend send); draft contains the approved PDFs only; package becomes `sent` only by Admin action; audit stores ids and counts. |
| **L6** | Signed copy upload (manual AutoFirma flow): upload signed PDF, `legal.document_signed`, status in the package. | L4 | Admin uploads a PDF linked to the package; stored privately; original kept. |
| **L7** | E2E (Admin, Seller, Viewer), accessibility, ES/EN i18n, update status in the docs. | L1–L6 | Matrix of roles verified end to end; docs updated from "proposed" to implemented. |
| **Lx** | **Future:** integrated signing, client portal delivery, foreign/EU invoicing variants, normalized origin enum, retention rules. | Decisions Q3, Q5, Q7, Q9 | Own spec each. |

## 13. Acceptance criteria (v1, overall)

1. Moving a lead to `Cliente` never generates or sends anything; it only creates a `proposed` package and its audit entry.
2. Only an Admin can approve, generate, prepare the draft and mark as sent; Seller and Viewer get 403 on those and cannot read documents or fiscal data.
3. Without an approval, no document exists for the lead; without Ociel pressing Send in Correo, nothing leaves GDW.
4. The proposed set follows the confirmed matrix and can be overridden by Ociel before approval.
5. Generation is blocked if required fiscal data is missing or the template is not approved by the legal agent.
6. Documents are in a private bucket, linked to the lead, immutable and versioned.
7. Every step produces an `entidad.verbo` audit event with no document content, no NIF/CIF/VAT and no addresses.

## 14. Open questions for Ociel

1. **Matrix (Q1).** Is the proposed origin × client-type mapping in section 4 right? In particular: which rows get (a), (b), (c) and which get the (d) combination? **PROPOSED, to be confirmed.**
2. **RGPD for landing leads (Q2).** Is the privacy-policy acceptance on the galladev.com form enough to need less (or none) of the data-processing information (hypothesis H1), or do you want (a) for everyone? Does the form record the acceptance (date, policy version)?
3. **Origin values (Q3).** Which `source` values will you actually use besides `web-galladev` (e.g. `manual`, `email`, `referral`, `upwork`…)? Do you want a normalized list or keep free text?
4. **Fiscal data location (Q4).** Separate `client_fiscal_data` table (proposed) or columns on `leads`? Is the lead's `companyName`/`address` ever reused as the starting value?
5. **Foreign and EU clients (Q5).** Do you need other documents for them (VAT treatment, intra-community operations), or just invoicing information? Is "no withholding" the only difference?
6. **PDF renderer (Q6).** Headless Chromium, a PDF library or an external service? Any layout or branding requirement (logo, fonts)? Languages: ES only, or ES and EN?
7. **Signature (Q7).** Is the manual AutoFirma flow acceptable for v1? Will the client also sign (counter-signature) and should GDW store that?
8. **RBAC (Q8).** Can a Seller see the fiscal data or the PDFs of their own clients, or stay at status only (proposed)? Should Viewer see the status?
9. **Retention (Q9).** How long are generated documents and fiscal data kept, and how does it fit the existing personal-data retention (12 months / 6 years)?
10. **Trigger edge cases (Q10).** If a lead returns to `Cliente` after an earlier package, propose a new package or reuse the previous one? Should a bulk status change to `Cliente` create several proposals?
11. **Email text (Q11).** Who writes the email subject/body, and in which languages? Which mailbox sends it (`ociel@`)?
12. **Legal agent workflow (Q12).** How is template approval recorded (name, date, version) so the system can enforce the gate?

Until answered: no work starts; Correo, leads and the audit log stay as they are.
