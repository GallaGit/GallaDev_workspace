# Automated Legal Documentation Package — Future Requirement

> **Status:** proposed, not implemented · requirements from Ociel plus legal and fiscal agent guidance of 2026-12-04; everything else is a draft pending validation · **Updated:** 2026-12-04
> **Do not present as current behavior:** there is no legal-package table, no `legal-documents` bucket, no `/api/legal/*` route, no PDF generation, no invoicing and no fiscal fields on leads. Documentation only: this spec brings no code and no migrations.
> **Not legal advice.** This spec defines a **system**. The rules in sections 4–6 and 11 are **guidance from Ociel's legal and fiscal agents** (criterio legal/fiscal 2026-12-04), recorded here so the system can implement them. Items tagged **[VERIFICAR]** are not confirmed and must be verified before use. Template contents must be reviewed by Ociel's legal department agent before any use (section 13).
> Spanish version: [`legal-docs.es.md`](./legal-docs.es.md).

## 1. Context and goal

When a lead becomes a client, Ociel (a Spanish autónomo programmer based in Valencia) must hand over a set of legal and fiscal documents. Doing it by hand is slow and easy to forget. The goal is a **documentation package** that GDW proposes, Ociel approves, GDW generates as final PDFs, Ociel signs, and Ociel reviews and sends from Correo.

Principle: **human in the loop at every outward step.** GDW prepares; Ociel decides, signs and sends.

### What exists today

| Piece | Current fact |
| --- | --- |
| Lead status | `LEAD_STATUSES` in `src/lib/domain/lead.ts` includes `Cliente` (legacy `Contratado` maps to it). Changes go through `PATCH /api/leads/:id` and audit as `lead.status_changed`. |
| Lead origin | Column `leads.source` (`text`, nullable, created in `20260913152449_init_leads.sql`; `Lead.source: string \| null`). Free text, not an enum, no check constraint. |
| Landing ingest | `POST /api/ingest/lead` sets `source = "web-galladev"` (`INGEST_SOURCE` in `src/lib/ingest/validate-ingest.ts`). Other channels (manual, email, referral, freelance platforms) have whatever the user typed, or null. |
| Fiscal data | None. Leads have `companyName`, `address`, `postalCode`, `city`, `province`, `email`, `phone`, but no NIF/CIF/VAT, client type or country. |
| Invoicing | None. GDW does not issue invoices. |
| Email | Correo (`/correo`, Resend) with drafts (`email_drafts`) and private attachments bucket `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`). See [`company-email.md`](./company-email.md). |
| Audit | `public.audit_log`, names `entity.verb`, server-only writes through `logAudit`, `lead_id` so a Seller sees events of their leads. See [`audit-trail.md`](./audit-trail.md). |
| Retention | A data-retention job exists (`20261020100000_data_retention.sql`). |
| Roles | `public.app_role`: `Admin`, `Seller`, `Viewer`. |

### Non-goals (v1)

- No code, migrations or dependencies in this PR; no change to `docs/security`.
- No legal text in this spec and no automatic legal interpretation: the system applies the rules of section 4; wording belongs to the legal agent.
- No native Verifactu and no storage of Ociel's certificate (sections 5 and 8).
- No automatic sending of anything, ever (section 9).
- No TicketBAI (Basque Country only; does not apply).
- No client-facing portal delivery (see [`client-portal.es.md`](./client-portal.es.md)); may be a later channel.

## 2. Glossary

| Term | Meaning |
| --- | --- |
| **Package** | The set of documents proposed for one lead when it becomes a client. One lead can have several packages over time. |
| **Template** | A versioned Markdown/HTML source for a document type and language. |
| **Approval** | The explicit Admin action authorizing generation. |
| **Origin** | `leads.source`: `web-galladev` (landing) or anything else. It affects only the art. 14 wording (section 4). |
| **Client notice** | The art. 13 RGPD information notice (one short text, same for every origin). |
| **Processor agreement** | Art. 28 RGPD data-processor agreement. |
| **ROI** | Registro de Operadores Intracomunitarios (modelo 036). |
| **VIES** | EU service that validates VAT numbers. |
| **Acknowledgement** | Proof that the client received a document (delivery log or a recorded acceptance). |

## 3. Trigger and human-in-the-loop gate

1. A lead moves to `Cliente` (existing flow). This **only proposes** a package: GDW creates a package in state `proposed`, computes the document set from the rules of section 4 and shows a banner on the lead. Nothing is generated, stored or sent.
2. If required data is missing (section 6) or the case is blocked (ROI, section 5), the package stays `proposed` with a checklist of what is missing or why it is blocked.
3. An **Admin** (Ociel) reviews the proposal, answers the processor checkbox (section 4) and presses **Approve**. Only then is generation enabled.
4. Approval is a separate explicit action (`POST`, Admin only, CSRF and rate limit like other mutations). Changing status to `Cliente` never approves; approving never changes the lead status.
5. If the lead leaves `Cliente` before approval, the package is `cancelled`. After approval, leaving `Cliente` does not delete generated documents.

State machine (proposed):

`proposed` → `approved` → `generated` → `signed` (signed PDFs uploaded and verified) → `drafted` (in Correo) → `sent` (marked by Ociel) · `cancelled` from `proposed`/`approved`. A package with no document needing Ociel's signature skips `signed`.

### Audit (no content)

Every step is recorded in `audit_log` with `entity = legal_package` (or `legal_document`, `invoice_data`), `entity_id` and `lead_id`. Names follow `entidad.verbo`. **Never** stored: document content, NIF/CIF/VAT, addresses, email bodies or the VIES response body; only ids, document types, template versions, counts, hashes and state.

| Action | When | Diff / `meta` |
| --- | --- | --- |
| `legal.package_proposed` | Lead reaches `Cliente` and a package is created | `meta`: `documents` (types), `rulesVersion`, `missingFields` (names), `blocked` (reason code) |
| `legal.package_updated` | Document set, processor checkbox or fiscal data changed before approval | field names only |
| `legal.package_blocked` | A rule blocks the case (e.g. EU reverse charge without ROI) | `meta.reason` (code) |
| `legal.package_approved` | Admin approves | `meta`: `documents` (types) |
| `legal.package_cancelled` | Lead left `Cliente` before approval, or Admin cancels | `meta.reason` |
| `legal.vies_checked` | VIES validation run | `meta`: `valid`, `country`, `checkedAt`, `proofSha256` |
| `legal.document_generated` | A final PDF is generated | `meta`: `type`, `templateVersion`, `sha256`, `size` |
| `legal.document_regenerated` | Regenerated after data/template change | same, plus `supersedes` |
| `legal.document_downloaded` | Admin downloads (signed URL issued) | `meta`: `type` |
| `legal.document_signed` | Ociel uploads a signed PDF and verification passes | `meta`: `type`, `sha256`, `signatureLevel` |
| `legal.signature_rejected` | Uploaded PDF is unsigned, altered or does not match the generated one | `meta.reason` |
| `legal.acceptance_recorded` | Client acceptance or acknowledgement is stored | `meta`: `type`, `method` (`countersign`, `click`, `email`, `delivery_log`) |
| `legal.draft_created` | Correo draft created with the signed documents | `meta`: `draftId`, document count |
| `legal.document_sent` | Ociel marks the package as sent after sending from Correo | `meta`: `messageId`, document count |
| `invoice.data_prepared` | Immutable invoice data created | `meta`: `number`, `kind` (`invoice`, `rectifying`), `sha256` |
| `invoice.exported` | Invoice data exported to the external tool | `meta`: `number` |

The audit action format check already accepts `entity.verb`; no change is expected there.

## 4. Documents per case (criterio legal/fiscal 2026-12-04)

Guidance from the legal and fiscal agents. It replaces the earlier proposed matrix. It is not legal advice; wording and conditions stay with the legal agent.

### Documents

| Document | When | Notes |
| --- | --- | --- |
| **Art. 13 RGPD client notice** | **Always** when a natural person is involved: private individual, autónomo, or a company's contact person. | **One short notice, the same for every origin.** The landing's privacy acceptance is **not enough**: the legal basis is the contract and legal obligations (art. 6.1.b/c) and new purposes must be disclosed. The client does **not** sign; **proof of delivery (the Resend log) is enough**. |
| **Art. 14 RGPD wording** | When the data came via a **referral or a platform** instead of from the client. | State where the data came from. Deliver within **1 month** or at **first contact**. It is a variant of the client notice, not a new document. |
| **Art. 28 RGPD processor agreement** | **Only** when Ociel will process the client's personal data (their shop, database, CRM). | GDW asks with a checkbox: **«¿accederé a datos personales del cliente?»** (default unset; the package cannot be approved until answered). Needs **acceptance by both parties**. |
| **Terms of service** | **Always.** | Needs **acceptance by both parties**. |
| **Consumer extras** (TRLGDCU) | **Private individuals (consumers).** | Pre-contract information (arts. 60 and 97) plus the **14-day withdrawal right** for distance contracts, with an **express request** if work starts earlier. **EU consumers** may get their own country's protection (Rome I, art. 6) **[VERIFICAR]** for each case. |
| **IRPF 7% letter** (art. 95.1 RIRPF) | **Only** Spanish companies and Spanish autónomos. | Minimum content below. GDW **stops generating it from 2029** (rate 15%). The payer must keep it signed, so a signature is advisable; store the acknowledgement. |
| **Invoicing information / invoices** | Always, by client type (section 5). | Always **full invoices**, never simplified. |

**IRPF letter minimum content:** professional (full name, NIF, fiscal address); payer (legal name, NIF); a statement of the activity start date and of **no professional activity in the previous year**; 7% for the start year and the two following (**2026–2028**); citation of **art. 95.1 RIRPF**; place, date and signature.

### Decision matrix — criterio legal/fiscal 2026-12-04

Origin does not change the bundle; it only changes the art. 14 wording. Rows are client types.

| Client type | Client notice (art. 13) | Processor (art. 28) | Terms | Consumer extras | IRPF 7% letter | Invoice treatment (section 5) |
| --- | --- | --- | --- | --- | --- | --- |
| ES company / autónomo | Yes | If checkbox = yes | Yes | No | **Yes** | VAT 21% + «Retención IRPF 7 % (art. 95.1 RIRPF)» |
| ES private individual | Yes | If checkbox = yes | Yes | **Yes** | No | VAT 21%, no withholding |
| EU company, VIES-valid VAT | Yes (contact person) | If checkbox = yes | Yes | No | No | No Spanish VAT, reverse charge. **Blocked until ROI confirmed** |
| EU company, no valid VAT | Yes | If checkbox = yes | Yes | See Q13 | No | Treated as private individual: VAT 21% |
| Non-EU company | Yes (contact person) | If checkbox = yes | Yes | No | No | «Operación no sujeta a IVA (art. 69.Uno.1º LIVA)» |
| Non-EU private individual | — | — | — | — | — | **Flag for manual review**; nothing is proposed automatically |

Origin effect (the only one): when `leads.source` indicates a referral or a platform, the client notice uses the **art. 14** wording; for the landing and direct channels it uses art. 13. `web-galladev` is the only landing value today; which `source` values count as "referral" or "platform" is Q3. A null or unknown `source` is treated as direct (art. 13) and flagged for Ociel to confirm.

Rules:

- The rules are **versioned config** (`rulesVersion`), not hard-coded, so a change in guidance does not need a code change. Ociel can adjust the set per package before approval (audited).
- "Spanish" is decided by `country = ES` plus client type; never inferred from the VAT format.
- The year rule is part of the config: the IRPF letter is not offered when the package date is 2029 or later.

## 5. Invoicing and Verifactu

### Invoice treatment by client type

| Client type | Treatment |
| --- | --- |
| ES company / autónomo | VAT 21% and a line **«Retención IRPF 7 % (art. 95.1 RIRPF)»**. |
| ES private individual | VAT 21%, no withholding. |
| EU company with a **VIES-valid** VAT number | No Spanish VAT; **«Inversión del sujeto pasivo»** (art. 6.1.m RD 1619/2012) quoting the client's VAT number. Requires Ociel to be registered in the **ROI (modelo 036)** and to file the **modelo 349**. **Ociel is NOT in the ROI today**, so GDW **blocks this case** until a setting confirms ROI registration. Store the **VIES check proof and date**. |
| EU company **without** a valid VAT number | Treated as a private individual (VAT 21%). |
| Non-EU company | **«Operación no sujeta a IVA (art. 69.Uno.1º LIVA)»**. |
| Non-EU private individual | **Flag for manual review.** |

Always **full invoices** (never simplified), with the mandatory fields of **art. 6 RD 1619/2012**.

### ROI block

- A setting (proposed `legal.roi_registered`, Admin only, default `false`) records that Ociel is registered in the ROI. While `false`, the EU-VIES-valid case is **blocked**: the package shows the reason, nothing is approved or generated for that invoice treatment, and `legal.package_blocked` is audited.
- Turning the setting on is audited (`settings.changed`); it does not retroactively change existing packages.
- The modelo 349 filing is out of GDW's scope (Ociel files it); the spec only reminds him in the blocked-case message.

### VIES validation

Run VIES for any EU VAT number before choosing the treatment. Store the result (valid/invalid, country, timestamp) and the proof (the response or consultation identifier) in the private bucket, with its `sha256`. If VIES is unavailable, the package stays `proposed` ("cannot verify"); it never assumes validity.

### Verifactu (RD 1007/2023)

If GDW issues invoices, it is an **invoicing system** under RD 1007/2023. The deadline was postponed by **RDL 43/2026** to **before 6 Oct 2028**. Requirements: **immutable invoices** (corrections only through **rectifying invoices**), a **hash-chained register**, a **QR code** and the **VERI*FACTU legend**.

- **Design now:** immutable invoice data and numbering, rectifying invoices as the only correction path, a monotonic series without gaps, and a record of the previous record's hash so a chain can be added later.
- **Recommended v1:** GDW **prepares the invoice data**; the **invoice is issued with an external Verifactu-ready tool** (Q14, still open). GDW stores the issued PDF/number as a reference, not as the legal register. Ociel will research the tool; examples only, **no recommendation**: Holded, Quipu. The deadline is **before 6 Oct 2028**.
- **Future slice:** native Verifactu (register, hash chain, QR, legend) with its own spec.
- **TicketBAI does not apply** (Basque Country only).

Invoices do **not** need a signature; signing them is optional (integrity, art. 10 RD 1619/2012).

## 6. Required client data (by type)

| Client type | Required | Recommended / optional |
| --- | --- | --- |
| ES company / autónomo | Legal name, NIF, full address, billing email | — |
| ES private individual | Name, address | NIF recommended, optional |
| EU company | Legal name, VAT with country prefix, address, **VIES proof** | — |
| Non-EU company | Legal name, tax ID, address, country, **proof of business** | — |
| Non-EU private individual | Manual review | — |

Common: client type and country (ISO 3166-1 alpha-2) are always required, and so is the checkbox answer for the processor agreement (section 4). Missing data blocks approval and the proposal lists what is missing.

Today `leads` has `companyName`, `address`, `postalCode`, `city`, `province` (commercial data, often from scraping). They are **not** assumed to be fiscal data: the fiscal fields are entered or confirmed explicitly.

### Where to store it (PROPOSED, future migration)

Option A (proposed): a **separate table** `client_fiscal_data`, one row per lead (`lead_id` unique, FK), with the fields above, `vies_status`, `vies_checked_at`, `vies_proof_path`, `updated_by`, `updated_at`. Reasons: sensitive data isolated, RLS stricter than `leads` (the whole `leads` row is readable by all roles), list queries do not carry it.

Option B: columns on `leads`. Simpler, but exposes fiscal data to every role that can read the lead and widens exports and the AI assistant's reach. **Decided (Q4, 2026-12-04): Option A**, a separate `client_fiscal_data` table linked to the lead (FK `lead_id`); `leads` is not modified.

Either way:

- **This is a future migration**, not part of this PR; any migration is applied by hand before deploy (repo convention).
- The processor checkbox (`processes_client_personal_data`, nullable boolean, null = unanswered) lives on the package, not on the lead.
- NIF/CIF/VAT format validation is advisory (warn, do not block); VIES is the authority for EU VAT.
- Fiscal data is **excluded** from audit diffs (field names only), AI assistant tools, lead exports and logs.

## 7. Generation

- **Templates:** versioned, Markdown or HTML with placeholders (`{{legalName}}`, `{{taxId}}`…), per document type and language (ES first, EN optional). A template has `id`, `type`, `language`, `version`, `status` (`draft`, `approved`), `approved_by_legal`. Only `approved_by_legal` templates can be used (section 13).
- **Final PDFs:** every document is generated **fully filled in**. Editing after signing breaks the signature, so any change after generation produces a **new** document that supersedes the old one, and the signature step starts again for it.
- **Rendering:** server-side HTML → PDF. The renderer is Q6. Placeholders are escaped; no remote resources are fetched while rendering (SSRF).
- **Storage:** Supabase Storage, new **private** bucket (proposed `legal-documents`, env var like `LEGAL_DOCUMENTS_BUCKET`), never public. Path `leads/{leadId}/{packageId}/{type}-v{templateVersion}.pdf` (signed copies `…-signed.pdf`). Access only through short-lived signed URLs issued by the server after an RBAC check. `storage.objects` RLS denies everyone except the service role (same posture as `email-attachments`).
- **Link to the lead:** each generated document is a row (proposed `legal_documents`: `id`, `package_id`, `lead_id`, `type`, `template_id`, `template_version`, `storage_path`, `sha256`, `size`, `signed_path`, `signed_sha256`, `created_by`, `created_at`, `supersedes`). Package table (proposed `legal_packages`): `id`, `lead_id`, `status`, `rules_version`, `document_types`, `processes_client_personal_data`, `proposed_by`, `approved_by`, `approved_at`, timestamps. Acceptance records (proposed `legal_acceptances`: `document_id`, `method`, `accepted_at`, `evidence_path`/`evidence_sha256`). Sketch only, **not** a migration; all with RLS.
- **Immutability:** a generated PDF is never edited; old versions remain for traceability.
- **Idempotency:** generating the same package twice does not duplicate documents unless data or template version changed.
- **Invoice data:** a separate immutable record (proposed `invoice_data`: number, series, kind, `rectifies`, customer snapshot, lines, taxes, withholding, treatment text, `prev_hash`, `hash`, `created_at`); no UPDATE or DELETE (trigger/RLS), corrections through `rectifying` rows only.

## 8. Signing

**Do NOT store Ociel's FNMT personal certificate in Vercel or Supabase** (nor its key or password). It also gives access to Hacienda and Seguridad Social.

### v1 flow (out-of-app signing, in-app verification)

1. GDW generates the **final PDFs** (section 7).
2. Ociel downloads them and **batch-signs them locally with AutoFirma** (PAdES; an advanced signature based on a qualified certificate).
3. Ociel **uploads the signed PDFs** back to GDW (Admin only).
4. GDW **verifies** each upload: it is a PDF carrying a signature, the signed content matches the generated document (the original bytes are an unmodified base of the signed revision), and the file is not empty or altered. A failure is `legal.signature_rejected`. A pass is `legal.document_signed`.
5. Only when all documents that need Ociel's signature are verified does GDW create the **Correo draft** (section 9).

Verification here checks structure and integrity, not legal validity; full validation of the certificate chain is part of the legal agent's guidance and a future improvement (Q7b).

### Signature levels

- A **simple signature** has legal value, but the burden of proof falls on Ociel.
- AutoFirma with a **software-held FNMT certificate** is an **advanced** signature, not strictly **qualified** **[VERIFICAR]**.

### Future option

A **qualified remote-signing provider**, or a signature provider (**Signaturit** / **DocuSign**) through an API, **with Ociel approving each signature** (no unattended signing). Needs its own spec and legal review.

### Client signature and acknowledgement

| Document | What the client must do | What GDW stores |
| --- | --- | --- |
| Art. 28 processor agreement | **Accept** (counter-signature, click-accept with a log, or express acceptance by email) | The acceptance (method, timestamp, evidence hash) |
| Terms of service | **Accept** (same options) | Same |
| Art. 13 / 14 client notice | Nothing; **proof of delivery** is enough | The Resend log reference |
| IRPF 7% letter | **Acknowledgement** (the payer must keep it signed) | The acknowledgement or delivery proof |
| Invoices | Nothing; signature optional | Number and hash |

**Decided (Q15, 2026-12-04):** acceptance of the art. 28 agreement and the terms is a click **«Estoy de acuerdo»** with an **evidence log**: timestamp, document version and hash, IP, user agent and email. The legal agent confirms it is one of the valid mechanisms. The client opens a single-use, expiring link from the email (no GDW account), sees the exact document and clicks; the record is append-only.

## 9. Delivery (Correo, no auto-send)

1. After all required signed PDFs are verified, Admin presses **Prepare email**. GDW creates a **draft** in Correo (`email_drafts`, Resend mailbox), addressed to the client's email, with the signed PDFs attached and a subject/body from a template (also reviewed by the legal agent). The art. 13/14 notice text may be the body or an attachment (legal agent decides).
2. Ociel opens the draft in `/correo`, edits as needed and **sends it manually**. GDW never calls Resend's send for a legal package on its own; there is no scheduler, retry-send or bulk send.
3. After sending, the package moves to `sent` when Ociel confirms ("Mark as sent" or via the sent message link). The Resend log reference is stored as the **proof of delivery** for the notices.
4. Attachments use the existing mechanism (`outbound-attachments*`) and its size limits (50 MB per file today); the antivirus rules of [`email-rich-editor.md`](./email-rich-editor.md) apply if they land.
5. The draft never puts fiscal data in the audit log, only ids.

## 10. RBAC

| Action | Admin | Seller | Viewer |
| --- | --- | --- | --- |
| See package **status** on the lead (state, document types) | Yes | Only for their leads | Yes (read-only) |
| See documents, invoice data or fiscal data (PDFs, NIF/CIF/VAT, address, VIES proof) | Yes | **No** (decided; Q8) | **No** (decided; Q8) |
| Edit fiscal data, processor checkbox, ROI setting | Yes | No | No |
| Adjust document set | Yes | No | No |
| **Approve** | **Yes** | No | No |
| Generate, upload signed PDFs, prepare draft, **send**, prepare invoice data | **Yes** | No | No |

Rules:

- Enforcement is server-side (route handlers and RLS), not UI-only. The status endpoint returns state and document **types** only, never fiscal fields or storage paths, for non-Admin.
- The Admin check follows the existing pattern for Admin-only mutations (`profiles.role` with the `session_epoch` check); other roles proposed elsewhere (e.g. Dev) get no access. The demo account gets none.
- Audit visibility follows the existing masking rules.

## 11. Retention (criterio legal/fiscal 2026-12-04)

| Data | Keep |
| --- | --- |
| Invoices | At least **4 years** (art. 66 LGT); **recommend 6**. |
| IRPF 7% letter | **2026–2028 plus 4 years**. |
| Art. 28 agreement and terms | Service duration **plus 5 years** (art. 1964.2 CC). |
| Art. 13/14 delivery proof | While the data is processed **plus 3 years**. |
| Unconverted leads | **12 months** (existing job). |

After the period: **block and then delete** (art. 32 LOPDGDD). Implementation: a `retain_until` per document or record computed at creation from its type, a block flag (no use, restricted access) before final deletion, and a hook in the existing retention job (`20261020100000_data_retention.sql`). The retention job must not delete a lead's documents or invoice data while a period is running, even if the lead itself is purged: the document keeps only what it needs. How this interacts with the existing lead purge is a design detail for L10. Deletions are audited by type and count, never content.

## 12. Risks

- **Legal correctness.** Wrong or outdated rules or templates are Ociel's liability. Mitigation: guidance dated and versioned (`rulesVersion`), [VERIFICAR] items kept visible, legal-agent review gate, no auto-send.
- **Certificate exposure.** The FNMT certificate gives access to Hacienda and Seguridad Social. Mitigation: it never enters GDW; signing is local.
- **Sensitive data exposure.** Fiscal data in tables readable by all roles, logs, audit, AI assistant or exports. Mitigation: separate table, RLS, exclusions, private bucket.
- **Wrong VAT treatment.** Reverse charge without ROI, or a stale VIES result. Mitigation: ROI block, stored VIES proof with date, re-check if old (Q13b).
- **Verifactu non-compliance** if GDW's invoice data is mutable. Mitigation: immutable numbering and rectifying invoices from the start; external tool for v1.
- **Signature breakage.** Editing after signing. Mitigation: final PDFs only, supersede instead of edit.
- **Status flapping.** `Cliente` → other → `Cliente` could duplicate packages. Mitigation: at most one open package per lead.
- **PDF rendering as attack surface** (SSRF, HTML injection from lead data). Mitigation: escape placeholders, no network at render time.
- **Retention conflicts.** Fiscal retention versus the lead purge. Mitigation: section 11.
- **Expiry of the 7% rate.** From 2029 the rate is 15% and the letter is not generated. Mitigation: year rule in the config, a visible warning near the end of 2028.

## 13. Legal disclaimer and review gate

- This spec defines the **system**, not legal advice. Sections 4–6 and 11 record guidance from Ociel's legal and fiscal agents (2026-12-04); **[VERIFICAR]** items are unconfirmed.
- The spec does not draft clauses or interpret rules; it applies the stated rules.
- **Every template** (documents, the email subject/body and any text shown to the client) must be reviewed and approved by **Ociel's legal department agent** before it is marked usable. The system enforces this with a template status; an unreviewed template cannot generate a document.
- The rules config (`rulesVersion`) is subject to the same review whenever it changes.

## 14. Slicing (proposed)

Each slice is a small PR with tests; every migration is applied by hand before deploy.

| Slice | Scope | Depends on | Acceptance criteria |
| --- | --- | --- | --- |
| **L0** | Docs only (this spec and the link in `GDW_context`). | — | Spec reviewed by Ociel; open questions answered or deferred; no code or migration in the PR. |
| **L1** | Fiscal data: migration (`client_fiscal_data` table, `leads` untouched), domain type, per-client-type validation, Admin edit UI, audit by field names, exclusion from exports/AI. | L0 | Required fields enforced per client type (section 6); `leads` gets no new column; non-Admin cannot read or write them (API and RLS tests); audit shows field names, never values; non-EU private individual is marked manual review. |
| **L2** | **VIES validation and ROI setting:** VIES check with stored proof and date; `legal.roi_registered` setting (default off). | L1 | A valid VAT stores proof (hash, date) in the private bucket; VIES down leaves the case unresolved, never "valid"; with ROI off the reverse-charge case is **blocked** (test); `legal.vies_checked` has no response body. |
| **L3** | **Packages and rules:** `legal_packages`, state machine, proposal on `Cliente`, rules as versioned config (section 4 matrix), **processor checkbox**, art. 13 vs 14 wording from `leads.source`, banner on the lead. | L1, L2 | Moving to `Cliente` creates one `proposed` package with the set from the matrix; nothing generated or sent; art. 14 variant for referral/platform; processor agreement only if checkbox = yes; consumer extras only for ES private individuals; IRPF letter only for ES company/autónomo and never from 2029; a second transition does not duplicate; Seller/Viewer see status only. |
| **L4** | Approval gate: Admin-only approve endpoint, missing-data and checkbox checklist, `legal.package_approved`. | L3 | Non-Admin gets 403; approval blocked while data is missing, the checkbox is unanswered or the case is blocked; no endpoint can generate from `proposed`; audit entry has no content. |
| **L5** | Templates and generation of **final PDFs**: versioned templates with `approved_by_legal`, rendering, private bucket + RLS, `legal_documents`, signed-URL download, audit. | L4, Q6, legal review | Unreviewed template refuses to generate; every placeholder filled or generation fails; PDF stored privately, linked to the lead; `sha256` recorded; regeneration supersedes, never overwrites; bucket not publicly readable (test). |
| **L6** | **Signed-PDF upload and verification:** Admin uploads signed PDFs; verify signature present and content matches; `legal.document_signed` / `legal.signature_rejected`; no certificate handling. | L5 | An unsigned or altered PDF is rejected; a PAdES-signed copy of the generated PDF is accepted and stored privately; the original is kept; the package becomes `signed` only when all required documents verify; no certificate, key or password is ever uploaded or stored (review item). |
| **L7** | Correo delivery and acknowledgements: "Prepare email" creates a draft only from verified signed PDFs; "Mark as sent"; delivery proof stored; client acceptance by click «Estoy de acuerdo» with an evidence log; `legal.draft_created`, `legal.document_sent`, `legal.acceptance_recorded`. | L6 | No send without Ociel pressing Send in Correo (test that no code path calls Resend send); draft refused while a required signed PDF is missing; the acceptance link is single-use and expiring and stores timestamp, document version and hash, IP, user agent and email in an append-only record (no UPDATE/DELETE); a changed document version needs a new acceptance; `sent` only by Admin action; Resend log reference stored; audit stores ids and counts. |
| **L8** | **Immutable invoice data:** `invoice_data` with numbering series, rectifying invoices, hash chaining of records, treatment by client type, export to the external Verifactu-ready tool. | L1, L2; Q14 (tool choice) before export | No UPDATE or DELETE possible on issued records (test); a correction creates a rectifying record; numbering has no gaps and is monotonic; each invoice carries the art. 6 RD 1619/2012 fields; treatment text matches section 5 for each client type; `invoice.data_prepared` / `invoice.exported` audited without amounts or tax ids. |
| **L9** | Retention: `retain_until`, block-then-delete, hook in the retention job, audit by type and count. | L5, L8 | Periods match section 11; documents inside a period survive a lead purge as specified; deletions audited without content. |
| **L10** | E2E (Admin, Seller, Viewer), accessibility, ES/EN i18n, update status in the docs. | L1–L9 | Role matrix verified end to end; docs updated from "proposed" to implemented. |
| **Lx** | **Future:** native Verifactu (register, hash chain, QR, legend) before **6 Oct 2028**; remote or provider signing (Signaturit/DocuSign) with per-signature approval; certificate-chain validation; client portal delivery; the 15% rate from 2029. | Decisions Q7b, Q14 (before **6 Oct 2028**) | Own spec each. |

## 15. Acceptance criteria (v1, overall)

1. Moving a lead to `Cliente` never generates or sends anything; it only creates a `proposed` package and its audit entry.
2. Only an Admin can approve, generate, upload signed PDFs, prepare the draft and mark as sent; Seller and Viewer get 403 and cannot read documents or fiscal data.
3. Without an approval no document exists; without Ociel pressing Send in Correo nothing leaves GDW.
4. The set follows the section 4 matrix; origin only changes the art. 14 wording; the processor agreement appears only when the checkbox is yes.
5. The EU VIES-valid case is blocked while the ROI setting is off; VIES proof and date are stored.
6. Documents are final, in a private bucket, linked to the lead, immutable and versioned; signed copies are verified before any draft is created; no certificate is stored.
7. Fiscal data lives only in `client_fiscal_data` (FK to the lead); `leads` is unchanged; only Admin can read it or the PDFs.
8. Client acceptance of the art. 28 agreement and the terms is a recorded click with an evidence log; EU reverse-charge cases stay blocked.
9. Invoice data is immutable, corrected only by rectifying records, and exportable to an external tool.
10. Every step produces an `entidad.verbo` audit event with no document content, no NIF/CIF/VAT and no addresses.

## 16. Decisions and open questions

### Resolved by the legal/fiscal guidance (2026-12-04)

- **Q1. Matrix.** Replaced by the section 4 matrix. Origin × client type is now client type only, with origin affecting just the art. 14 wording.
- **Q2. RGPD for landing leads.** The landing's privacy acceptance is **not enough**; the same short art. 13 notice goes to every origin (legal basis art. 6.1.b/c). Proof of delivery (Resend log) suffices; the client does not sign.
- **Q5. Foreign and EU clients.** Defined in sections 4–6 (VIES-valid EU: reverse charge with ROI block; EU without VAT: as private; non-EU company: not subject; non-EU private: manual review).
- **Q7. Signature.** Section 8: local AutoFirma batch signing, signed PDFs uploaded and verified, certificate never stored; remote or provider signing as a future option.
- **Q9. Retention.** Section 11.

### Decisions by Ociel (2026-12-04)

- **Q16. ROI.** EU reverse-charge clients **stay blocked**: no ROI registration is planned for now. The `legal.roi_registered` setting stays off; GDW offers no alternative flow.
- **Q4. Fiscal data location.** A separate **`client_fiscal_data`** table linked to the lead (FK `lead_id`). `leads` is **not modified**. Whether the lead's `companyName`/`address` may prefill it remains open (Q4b).
- **Q8. RBAC.** Seller and Viewer **cannot** see fiscal data or PDFs for now; **Admin only**. They still see the package status (state and document types). Revisit later if Ociel wants otherwise.
- **Q15. Client acceptance.** Click **«Estoy de acuerdo»** with an evidence log (timestamp, document version and hash, IP, user agent, email) for the art. 28 agreement and the terms; one of the valid mechanisms per the legal agent (section 8).
- **Q14 stays open.** Ociel will research the external Verifactu-ready tool (examples: Holded, Quipu; no recommendation). Deadline: before 6 Oct 2028.

### Open questions

4b. **Prefill (Q4b).** May the lead's `companyName`/`address` prefill the fiscal data as a starting value?

3. **Origin values (Q3).** Which `source` values count as "referral" or "platform" (art. 14 wording)? Normalized list or free text? What should a null `source` do (proposed: art. 13 and flag)?
6. **PDF renderer (Q6).** Headless Chromium, a PDF library or an external service? Branding (logo, fonts)? ES only or ES and EN?
7b. **Signature validation depth (Q7b).** Is structure/integrity verification enough for v1, or must GDW validate the certificate chain? **[VERIFICAR]** the advanced vs qualified level of a software-held FNMT certificate.
10. **Trigger edge cases (Q10).** If a lead returns to `Cliente` after an earlier package, propose a new package or reuse the previous one? Should a bulk change to `Cliente` create several proposals?
11. **Email text (Q11).** Who writes the email subject/body, in which languages, and which mailbox sends it (`ociel@`)? Is the notice the body or an attachment?
12. **Legal agent workflow (Q12).** How is template and rules approval recorded (name, date, version) so the system can enforce the gate?
13. **EU company without a valid VAT (Q13).** Treated as a private individual for VAT; should the consumer extras also apply, or only the VAT treatment? How often must a VIES result be re-checked (Q13b)?
14. **Invoicing tool and numbering (Q14), OPEN.** Ociel is researching the tool (examples: Holded, Quipu; no recommendation; deadline before 6 Oct 2028). Which numbering series and format, and who owns the series (GDW or the tool)?
17. **Non-EU private individuals (Q17).** What does "manual review" mean in practice (who decides, which template)?

Until answered: no work starts; Correo, leads and the audit log stay as they are.
