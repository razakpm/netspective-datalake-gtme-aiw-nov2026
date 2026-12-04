# Implementation Plan: Engagement and Reply Intelligence

**Branch**: `010-engagement-reply-intelligence` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/010-engagement-reply-intelligence/spec.md` (clarified 2026-12-03)

## Summary

Receive email provider notifications safely (verified, stored raw first, processed once), turn them and the events of features 006 to 009 into one engagement history per account and contact, read inbound replies with an opt-out rule that never waits for a model, let the Reply Agent suggest a category and extract buyer information as advice, turn confirmed extracts into buyer-confirmed signals, and send a reply only after a person approves its exact text. Behaviour lands in the existing `engagement` module; pure rules in `packages/domain/src/{webhooks,replies,engagement}`; two AI contracts; one small provider interface for fetching SNS signing certificates.

Technical approach (details in [research.md](research.md)): the architecture of features 001 to 009. Interim SQLite behind `Tx` (ADR-015) with migrations `0030` to `0032`, audit in the same transaction as every change (refusals audited with codes only), identifier-only outbox events, the PHI guard on every delivery and every reply before anything else reads it, the LLM gateway with a typed `ModelInput` allow-list, the job service for webhook processing, the projector, retention and reply sending.

**Important decisions and departures**: (1) feature 001's webhook foundation (US5) was specified but never built; it is built here as designed, with a second verification mode for Amazon SNS signatures, because SES delivers both events and inbound mail through SNS (R-02, R-03); (2) **no new dependency**: SNS RSA verification uses `node:crypto`, and a bounded MIME reader lives in the domain package (R-03, R-06); (3) opt-outs from provider events go through feature 009's `DeliveryEvents.record` and `contacts.applyOptOut`, never a second path (R-04); (4) the reply opt-out rule is deterministic, reads only the new text, runs before the guard's hold decision can stop it and before any model, and the assistant can only raise an opt-out for a person to confirm (R-09, R-10); (5) replies are matched by thread first, which needs the provider's `Message-ID` recorded on each sent message (`message.thread_ref`, a small change to feature 009) (R-08); (6) the engagement history is built by a **cursor projector over the outbox**, which also serves as the backfill, because no dispatcher runs in the process (R-13); (7) `workshops` and `qualification` already import `engagement`, so the facts needed from them come through ports filled at composition (R-01); (8) a genuine reply may carry `Re:`; feature 009's message check gains a flag for it (R-12); (9) the `email_optout.source` CHECK is widened to `reply` by a forward-only table rebuild (data-model).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Fastify 5 (+ `@fastify/rate-limit`, raw body access for the webhook route), Zod 4, `node:sqlite` via `@gtm/db`, uuid v7, `node:crypto` (HMAC, RSA-SHA256), Next.js / React for the screens. **No new dependency.**

**Storage**: interim SQLite (ADR-015); migrations `0030_webhooks.sql`, `0031_engagement_events.sql`, `0032_replies.sql`; append-only and fixed-column triggers as in [data-model.md](data-model.md); every new column in `COLUMN_CLASSIFICATION`. Raw webhook bodies and reply text are removed after 3 months (90 days, decided by the project owner 2026-12-03).

**Testing**: Vitest (unit, integration, contracts). Table tests for HMAC and SNS verification (synthetic SNS messages signed in the test with a generated key), windows, the certificate URL allow-list, the MIME reader, the new-text extractor, the unsubscribe corpus (≥40 positive, ≥30 negative), weights, the extract verifier and event payloads; integration tests through the real routes for ingress, normalisation, suppression, rematch, replies, classification with the fake model, drafts, approval, sending through the fake provider, extract confirmation, the projector and backfill, retention; contract tests for all 21 operations; audit coverage for every write route; screen tests; a Playwright test on request.

**Target Platform**: Linux (same containers). The worker runs `webhooks.process`, `webhooks.rematch`, `engagement.project`, `engagement.retention` and `reply.send`.

**Project Type**: Web application, modular monolith (`apps/api`, `apps/web`, `packages/*`).

**Performance Goals**: the webhook route answers within 500 ms at the configured size limit (processing is asynchronous); an opt-out from a provider event or a reply takes effect within one minute (in practice within the processing job) (SC-003); the projector keeps the history within two minutes of the source event; the worker polls every second, so a delivery's opt-out is applied by the first processing run after it arrives; the reply page lets an operator triage in under two minutes (SC-009).

**Constraints**: non-PHI only (the guard on every delivery, including failed ones, and on every reply before storage or any model); no model call in verification, de-duplication, the opt-out rule, matching, weighting, eligibility or the send gate; the assistant classifies, extracts and drafts as advice only, off by default, and can neither suppress, confirm, approve nor send; secrets by reference only, never logged; no outbound call driven by inbound content except two allow-listed ones through the certificate fetcher: fetching an SNS signing certificate (only from `https://sns.<region>.amazonaws.com/…pem`, cached by URL, with a timeout and a size cap, no redirects followed) and visiting an SNS subscription URL after an administrator confirms it; no reply body, quote or address in any audit record, log or event.

**Scale/Scope**: hundreds of notifications a day and tens of replies; 3 migrations, about 12 new tables and 2 changed; 21 operations over 19 paths (one public); 6 new events; 6 permissions (2 restricted); 2 AI contracts; 1 provider interface with a fake and an HTTP implementation; 4 screens.

Numeric defaults (windows, size and rate limits, the 30-day match window, retention periods, weights, the projector interval) are hypotheses, configurable, in research R-19, R-22 and open question #59.

## Constitution Check

*GATE: passes before research; re-checked after Phase 1 design (end of section).*

| # | Principle | Plan response | Status |
|---|---|---|---|
| I | Evidence before inference | Every extract carries its exact quote; an extract without one is dropped; engagement events reference their source record. | Pass |
| II | Buyer-confirmed vs assumption | Extracts stay suggestions; only a person's confirmation creates a `buyer_confirmed` signal. | Pass |
| III | Provenance | Raw deliveries stored with verification results; analyses record model and prompt; confirmations, approvals and sends record who and when. | Pass |
| IV | Non-PHI by default | The guard runs on every delivery and reply before storage or a model; a held reply keeps no body. | Pass |
| V | No unsupported claims | Reply drafts pass feature 009's content checks; a fact must be an approved claim. | Pass |
| VI | ICP focus | Engagement is recorded for any account but changes no ICP fit; replies do not create accounts. | Pass |
| VII | Buyer value before volume | No automatic responses, sequences or tracking; one reply per answer. | Pass |
| VIII | Human approval | Every reply needs a person's approval of the exact text; AI and system actors hold no approval right. | Pass |
| IX | Deterministic rules | Verification, de-duplication, the opt-out rule, matching, weighting and the send gate are plain, versioned, table-tested code. | Pass |
| X | Structured AI outputs | Two schema-validated contracts; invalid output rejected and audited. | Pass |
| XI | Untrusted input | Reply text reaches the model only as a data block with no tools; injection is flagged and ignored; webhook content never drives a call. | Pass |
| XII | Explainable | Each engagement event shows its category, strength and weights version; each opt-out names its rule or source. | Pass |
| XIII | Capacity first-class | A no-show is recorded as an internal capacity signal; drafts cannot offer an unavailable offer (009 checks). | Pass |
| XIV | Privacy and minimisation | Opt-outs everywhere at once; no tracking added; attachments never stored; bodies removed at retention. | Pass |
| XV | Provider independence | SNS and SES specifics sit in source parsers and one provider interface; domain code imports no vendor. | Pass |
| XVI | Modular monolith | `engagement` reads others through public indexes and ports; no cycle; no new deployable. | Pass |
| XVII | Test before autonomous action | The opt-out rule, verification and the send gate are test-first; the corpus is an acceptance test. | Pass |
| XVIII | Hypotheses labelled | Weights, phrase set, windows, limits, retention and the role mapping are labelled hypotheses. | Pass |
| Eng. standards | strict TS, forward-only migrations, idempotent handlers, correlation IDs, redacted logs | Same; every job is idempotent by key. | Pass |
| Security baseline | RBAC, audit every change, TLS | 6 permissions, 2 restricted; the public route verified and rate limited; secrets by reference. | Pass |
| Quality gates | clarify ✔, analyze, converge; 80% coverage on `packages/domain` | New pure code table-tested. | Pass |

**Gate result (pre-research)**: PASS, with the webhook foundation built here, the SNS verification mode, the MIME reader, `message.thread_ref`, the `email_optout` rebuild and the ports recorded under Complexity Tracking.

**Post-design re-check**: PASS. Items for confirmation (open question #59): the weights, the phrase set, the windows and limits, retention, the role mapping, and that ICP fit and jurisdiction do not gate a reply to someone who wrote to us.

## Project Structure

### Documentation (this feature)

```text
specs/010-engagement-reply-intelligence/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R-01 to R-22
├── data-model.md        # Phase 1: tables, typed values, states, events, permissions
├── quickstart.md        # Phase 1: run and validation guide (V1 to V38)
├── contracts/
│   └── engagement.openapi.yaml
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
packages/domain/src/
├── webhooks/{hmac,sns,window,index}.ts                      # pure verification helpers and canonical strings
├── replies/{mime,new-text,unsubscribe,unsubscribe-rules.json,verify-extracts,match,index}.ts
├── engagement/{weights.json,weights,index}.ts
└── events/feature010.ts
packages/providers/src/
├── interfaces/certificates.ts                               # CertificateFetcher (allow-listed hosts only)
├── fakes/certificates.ts
└── adapters/https-certificates.ts
packages/ai-contracts/src/
├── replies.ts                                               # reply-classification, reply-draft
└── prompts/{reply-classification.md,reply-draft.md}
packages/db/
├── migrations-sqlite/0030_webhooks.sql  0031_engagement_events.sql  0032_replies.sql
└── src/classification.ts, src/seed/                         # sources (disabled), buyer_reply_statement type
apps/api/src/modules/
├── engagement/{webhook-ingress,webhook-sources,webhook-process,ses-events,inbound,replies,classify,extracts,drafts,reply-send,projector,history,retention,ports,routes-*}.ts
├── campaigns/                                               # message.thread_ref recorded on send; checkMessage genuineReply
├── contacts/opt-out.ts                                      # source `reply`
├── signals/index.ts                                         # buyer-confirmed record entry used by extracts
└── providers/llm-gateway.ts                                 # ModelInput gains `reply`
packages/providers/src/interfaces/email.ts                   # EmailAccepted.messageIdHeader
apps/api/src/{engagement-stack.ts,app.ts,config/index.ts,worker/engagement-handlers.ts}
apps/web/src/
├── app/replies/{page.tsx,reply-inbox.tsx}  app/replies/[id]/{page.tsx,reply-page.tsx,extracts-panel.tsx,draft-panel.tsx}
├── app/accounts/[id]/engagement-panel.tsx
├── app/admin/webhooks/{page.tsx,webhook-sources.tsx}
├── components/nav.tsx                                       # + Replies, Webhooks (existing item now live)
└── lib/{replies-api.ts,engagement-api.ts}
tests/fixtures/replies/                                      # MIME messages, corpora, SNS messages, model outputs
docs/adr/ADR-024-webhooks-and-reply-intelligence.md
```

**Structure Decision**: Option 2 (web application / modular monolith) as features 001 to 009. `engagement` gains the new behaviour; `campaigns`, `contacts`, `signals` and `providers` get the small additions listed. Later features read `engagement_event` through `engagement`'s public index and the six events; none receives a reply body or an address.

## Dependencies and ordering

- **Feature 001**: the PHI guard, gateway, jobs, outbox, audit and the webhook design. **Feature 009**: sent messages, `DeliveryEvents.record`, `contacts.applyOptOut`, eligibility, the content checks, rendering, the email provider and unsubscribe tokens. **Features 003, 005 to 008**: signals, claims, form and download requests, workshops and confirmed qualification facts (the last two through ports).
- **Order**: pure rules test-first (verification, MIME, new text, opt-out corpus, weights, verifier), then the tables, then the ingress and processing of provider events, then replies with the opt-out rule and the guard, then classification and extraction, then extract confirmation, then drafts, approval and sending, then the projector and backfill, then retention, the screens and the scenario tests.

## Complexity Tracking

| Item | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| Building feature 001's webhook foundation here | It was specified but never built; this feature is its first user | Waiting would leave provider events unreceived |
| An `sns` verification mode beside HMAC | SES sends events and received mail through SNS, which signs with RSA certificates | A shared secret is not available from SNS; trusting IP ranges is not verification |
| A `CertificateFetcher` provider interface | The signing certificate must be fetched from AWS, only from allow-listed hosts, testably | Fetching inside the domain would add I/O to pure code |
| A bounded MIME reader in the domain | Replies arrive as raw MIME; only headers and one text body are needed | A library adds a dependency that reads attachments |
| `message.thread_ref` and `EmailAccepted.messageIdHeader` | Thread matching needs the `Message-ID` each send used | Address-only matching misattributes forwarded and shared mailboxes |
| Rebuilding `email_optout` to allow `reply` | SQLite cannot widen a CHECK in place | Reusing `link` or `provider_event` would mislabel the source |
| A cursor projector over the outbox | One history without a running dispatcher, and the same code is the backfill | Dispatcher handlers would never run today; copying from other modules' tables breaks boundaries |
| Ports for workshop and qualification facts | Those modules already import `engagement` | Importing them would create a cycle |
