# Implementation Plan: Content and Communication

**Branch**: `009-content-communication` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-content-communication/spec.md` (clarified 2026-12-02)

## Summary

Turn a validated problem into a content opportunity, write content in which every fact is an approved claim and every personal line uses only allowed inputs, build a campaign with a stored reason for each recipient, decide eligibility by plain rules at build time and again immediately before each send, require a human approval record over the exact message version, and send through one email provider interface with unsubscribe, rate limits, retries and idempotency. Behaviour lands in the `content` and `campaigns` modules, pure rules in `packages/domain/src/content` and `packages/domain/src/campaigns`, and one new provider interface (`EmailProvider`) with an in-memory fake, a Mailpit adapter for development and a hand-signed Amazon SES adapter.

Technical approach (details in [research.md](research.md)): follow the feature 001 to 008 architecture. Persistence is the interim SQLite adapter behind `Tx` (ADR-015) with forward-only migrations `0027` to `0029`, audit in the same transaction as every change (a refusal is audited too, codes only), identifier-only outbox events, the PHI guard on every text, the LLM gateway with a typed `ModelInput` allow-list for the assistant, and the existing job service and dispatcher for the send pipeline (the runbook's pg-boss arrives with Postgres).

**Important decisions and departures**: (1) a `fact` statement in content **is** an approved claim, so the feature 005 checker treats it as covered by construction, and anything else is unsupported (R-03); (2) eligibility is one pure, ordered, versioned function, evaluated at build and again by the send job, and nothing in this feature overrides a reason (R-08); (3) an approval record covers exact message versions through a hash, and any change creates a new message version that no approval covers (R-10); (4) the send job is idempotent on four layers (job key, unique message version, compare-and-set state, stored provider id), and an **ambiguous** provider error is never retried blindly (R-14); (5) unsubscribe, hard bounce and complaint write an `email_optout` row **and** a feature 002 suppression record in one transaction through a new `contacts.applyOptOut` (R-12, R-16); (6) the account table gains a nullable `country`, because the clarified jurisdiction rule needs one and none exists (R-20); (7) SES is called with a hand-signed REST client, so there is **no new dependency** (R-13); (8) the runbook's "ContentOpportunity" and "ClaimReview" AI contracts become `content-draft@1.0.0` and `claim-review@1.0.0`, both advisory (R-06); (9) receiving provider events (webhooks) stays in feature 010, which calls `DeliveryEvents.record` (R-16); (10) the role mapping, rate limits, rule definitions and jurisdiction policy are hypotheses (open question #57).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Fastify 5 + zod-to-openapi, Zod 4, `node:sqlite` via `@gtm/db`, uuid v7, `node:crypto` (HMAC, SigV4), Next.js / React for the screens. **No new dependency.**

**Storage**: interim SQLite (ADR-015); migrations `0027_content.sql`, `0028_campaigns.sql`, `0029_email_delivery.sql`; triggers refuse UPDATE and DELETE on the append-only tables in [data-model.md](data-model.md) and fix the columns that may not change; every new column registered in `COLUMN_CLASSIFICATION`. No new file storage. No email address is copied: a message stores the recipient by id and the provider call reads the address at send time.

**Testing**: Vitest (unit, integration, contracts). Table-driven tests over eligibility (every reason, combinations, order, build and send time), approval reasons, the personalisation corpus, the message checks (footer, headers, evasion), the rate allowance, the unsubscribe token and the content checks; the whole pipeline with the fake provider (approval gate, send-time exclusion, idempotency under duplicate jobs, retry classes, ambiguous failure, rate limit, unsubscribe between queue and send); the assistant with the fake model (an invented claim, a restricted claim stated as approved, an injection in evidence, patient-like text); the SES adapter against recorded requests with a fake `fetch`; permissions and audit coverage for every write route; the OpenAPI contract; screens with Testing Library; Scenarios E and F end to end; a Playwright test on request.

**Target Platform**: Linux (same containers as 001 to 008). A worker runs the `email.release` tick and the `email.send` handler; Mailpit is an optional development container.

**Project Type**: Web application, modular monolith (`apps/api`, `apps/web`, `packages/*`).

**Performance Goals**: a campaign build for 100 contacts under 3 seconds; a content check under 300 ms; the approval screen readable in under two minutes (spec SC-010); an unsubscribe effective on the recipient's next send within one minute (in fact, at once, SC-008); throughput bounded by the configured rate limits, not by the code.

**Constraints**: non-PHI business data only (the guard on every text, and on the outbound body once more); no model call in any eligibility, approval, check, suppression or send decision; the assistant only drafts and advises, off by default, and cannot approve or send; no message without an approval record where one is needed; nothing is sent to a real address in tests or development; no price, amount or secret in any column, event or log; no address, subject or body in any audit record; real sending is off unless `EMAIL_SEND_ENABLED` is on with a real provider, credentials and a verified sender identity.

**Scale/Scope**: a few campaigns a week of at most 500 recipients; 3 migrations, about 20 new tables; 32 operations over 26 paths; 6 events; 9 permissions (3 restricted); 1 new provider interface with 3 implementations; 2 AI contracts; 3 areas of screens and 1 public page.

Numeric defaults (rate limits, the signal-cluster size, the recipient cap, the model cap) and the rule definitions (first-time, high-value, uncertain) are hypotheses, configurable, listed in research R-21 and R-25 and open question #57.

## Constitution Check

*GATE: passes before research; re-checked after Phase 1 design (end of section).*

| # | Principle | Plan response | Status |
|---|---|---|---|
| I | Evidence before inference | An opportunity needs a validated hypothesis or a cluster with evidence; a recipient's reason cites evidence and contradicting evidence; a draft statement cites a claim or is flagged. | Pass |
| II | Buyer-confirmed vs assumption | A hypothesis appears only as a question; an uncertain hypothesis needs approval; no status is upgraded by the assistant. | Pass |
| III | Provenance | Content versions, drafts (model, prompt, schema), approvals, eligibility checks, attempts and events record who, when and what was read. | Pass |
| IV | Non-PHI by default | The guard runs on every text and on the outbound body; the audit and events never hold a body or an address. | Pass |
| V | No unsupported claims | Fact statements are approved claims; the 005 checker runs on every version; a restricted claim blocks approval; no price exists. | Pass |
| VI | ICP focus | An opportunity or campaign for an excluded or on-hold ICP is refused. | Pass |
| VII | Buyer value before volume | A substantive section must come first; a recipient needs a reason; there are no sequences or volume targets. | Pass |
| VIII | Human approval | Restricted approval rights; the author never approves; an AI or system actor holds none and can neither approve nor send; approval covers exact versions. | Pass |
| IX | Deterministic rules | Eligibility, approval reasons, personalisation, message checks, rate allowance and the send gate are plain, versioned, table-tested code; none imports a model. | Pass |
| X | Structured AI outputs | Two schema-validated contracts; invalid output is rejected and audited. | Pass |
| XI | Untrusted input | Evidence and claim text reach the model as data blocks; an injection test shows nothing changes. | Pass |
| XII | Explainable | Why this person, offer and now are stored; each exclusion names its rule. | Pass |
| XIII | Capacity first-class | An offer with exhausted capacity cannot be a call to action or a campaign offer; the alternative is shown. | Pass |
| XIV | Privacy and minimisation | No address copied; opt-outs honoured at once everywhere; honest identity; minimal footer; no trackers. | Pass |
| XV | Provider independence | `EmailProvider` interface with a fake; the SES API appears only in an adapter; domain code imports no vendor. | Pass |
| XVI | Modular monolith | `campaigns` reads `content` one way; other modules only through public indexes; no new deployable. | Pass |
| XVII | Test before autonomous action | Eligibility, approval and the send gate are test-first; Scenarios E and F are always-on tests. | Pass |
| XVIII | Hypotheses labelled | Themes, thresholds, rate limits, rule definitions and the role mapping are labelled hypotheses. | Pass |
| Eng. standards | strict TS, forward-only migrations, idempotent handlers, correlation IDs, redacted logs | Same mechanisms; the send job is idempotent by construction. | Pass |
| Security baseline | RBAC, audit every change, TLS | 9 new permissions, 3 restricted; audit in-transaction including refusals; the SES call is over TLS and its secret never logged. | Pass |
| Quality gates | clarify ✔, analyze, converge; 80% coverage on `packages/domain` | New pure code covered by table tests. | Pass |

**Gate result (pre-research)**: PASS, with the `account.country` column, the hand-signed SES client, the renamed AI contracts and the new `contacts.applyOptOut` recorded under Complexity Tracking.

**Post-design re-check**: PASS. Items flagged for confirmation (open question #57): the role mapping, Amazon SES as the first adapter, the one organisation-wide sender identity, the US-only baseline policy, the three approval rule definitions, the rate limits and the signal-cluster size.

## Project Structure

### Documentation (this feature)

```text
specs/009-content-communication/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R-01 to R-25
├── data-model.md        # Phase 1: tables, typed values, states, events, permissions
├── quickstart.md        # Phase 1: run and validation guide (V1 to V43)
├── contracts/
│   └── content.openapi.yaml
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
packages/domain/src/
├── content/{statements,checks,personalisation,themes,index}.ts           # pure rules and schemas
├── campaigns/{eligibility,rationale,approval,render,message-checks,rate,unsubscribe-token,index}.ts
└── events/feature009.ts                                                  # strict event payloads
packages/providers/src/
├── interfaces/email.ts                                                   # EmailProvider
├── fakes/email.ts                                                        # in-memory, scriptable
└── adapters/{mailpit-email.ts,ses-email.ts}                              # dev adapter; hand-signed SES v2
packages/ai-contracts/src/
├── content.ts                                                            # content-draft and claim-review schemas
└── prompts/{content-draft.md,claim-review.md}
packages/db/
├── migrations-sqlite/0027_content.sql  0028_campaigns.sql  0029_email_delivery.sql
└── src/classification.ts                                                 # + seed of compliance policy version 1
apps/api/src/modules/
├── content/{repository,opportunities,assets,review,checks,assistant,model,events,routes,index}.ts
├── campaigns/{repository,campaigns,recipients,eligibility,messages,approvals,send,release,unsubscribe,delivery-events,settings,events,routes,index}.ts
├── contacts/index.ts                                                     # + applyOptOut
├── accounts/                                                             # country on read and patch
├── hypotheses/ signals/ icp/ offers/ index.ts                            # + small read-only exports (R-01)
└── providers/llm-gateway.ts                                              # ModelInput gains `content`
apps/api/src/{content-stack.ts,campaigns-stack.ts,app.ts,config/index.ts,worker/campaign-handlers.ts}
apps/web/src/
├── app/content/{page.tsx,content-view.tsx}  app/content/[id]/{page.tsx,asset-editor.tsx,findings-panel.tsx,assistant-panel.tsx}
├── app/campaigns/{page.tsx,campaigns-view.tsx}  app/campaigns/[id]/{page.tsx,campaign-workspace.tsx,recipients-panel.tsx,message-preview.tsx,send-panel.tsx}
├── app/campaigns/approvals/{page.tsx,approval-queue.tsx}
├── app/settings/email/{page.tsx,email-settings.tsx}
├── app/public/unsubscribe/[token]/{page.tsx,unsubscribe-form.tsx}
├── components/nav.tsx                                                    # + Content, Campaigns, Email settings
└── lib/{content-api.ts,campaigns-api.ts}
tests/fixtures/content/                                                   # orgs, contacts, claims, lines, scripted outputs
docs/adr/ADR-023-content-and-email-sending.md
```

**Structure Decision**: Option 2 (web application / modular monolith) exactly as 001 to 008. `content` and `campaigns` are filled in; `contacts`, `accounts`, `hypotheses`, `signals`, `icp` and `offers` gain only the small additions listed; `providers` gains one interface, one fake and two adapters. Public functions later features call: `DeliveryEvents.record` (feature 010 webhooks), the six events (010, 011, 012), and the opt-out and send-state reads; none exposes an address or a body.

## Dependencies and ordering

- **Feature 005**: the claims register, the claim checker and the offers' capacity. **Features 002 to 004 and 006**: contacts, suppression, consent, ICP fit, hypotheses, signals and the routing result. **Feature 001**: the PHI guard, the gateway, jobs, the outbox and the audit trail. Feature 007 and 008 are not read.
- **Order**: pure rules first and test-first (eligibility, approval reasons, personalisation, message checks, rate allowance, token), then the tables and the provider interface with its fake, then opportunities and content with checks, then the assistant, then campaigns and recipients, then approval, then the send pipeline and unsubscribe, then sender identity and policy, then the real adapters, the screens and the scenario tests.
- Feature 010 will receive provider webhooks and call `DeliveryEvents.record`, read the sent messages and unsubscribe events, and draft replies; feature 011 will read the outcomes; feature 012 will read the events. None of them gets an address or a body from this feature.

## Complexity Tracking

| Item | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| A nullable `account.country` | The clarified jurisdiction rule needs a recorded country, and the account has only free-text geography | Parsing geography is unreliable; a per-contact country has no source |
| A hand-signed SES client | One real adapter with custom headers, no new dependency | The AWS SDK adds a large dependency for two calls; the interface allows it later |
| `contacts.applyOptOut` writing both an opt-out and a suppression record | Unsubscribe must take effect everywhere at once, and eligibility needs the reason | Free-text suppression reasons cannot be classified; two writes in two places could disagree |
| Four layers of send idempotence | The acceptance criterion is "idempotent on (campaign_recipient_id, message_version)" and a provider offers no idempotency key | A single unique key would not protect against a retried job after an ambiguous failure |
| A separate `ambiguous` error class that is never retried blindly | A timeout after the request was sent may or may not have sent the email | Retrying would risk a duplicate to a real person |
| Approval by exact message version and hash | Spec FR-024: any change must void the approval | A campaign-level flag would let a changed message go out under an old approval |
| Two AI contracts (`content-draft`, `claim-review`) in place of the runbook's names | The runbook's "ContentOpportunity" contract is the drafting contract; "ClaimReview" is advice | Using the entity names would blur what a model may return |
