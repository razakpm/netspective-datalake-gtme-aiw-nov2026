---
description: "Task list for Feature 009 — Content and Communication"
---

# Tasks: Content and Communication

**Input**: Design documents from `/specs/009-content-communication/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included and written first. Constitution Principle XVII forbids shipping automated behaviour without unit, contract and scenario tests, and the runbook asks for suppression and eligibility tests first. Every pure rule (eligibility, approval reasons, personalisation, content checks, message checks, rate allowance, unsubscribe token, rendering) is preceded by its failing table test.

**Organization**: Setup → Foundational (schema, events, permissions, provider interface and fake, read exports, harness) → the P1 stories in the order the chain needs them (US1 opportunities, US2 claim-reviewed content, US3 personalisation, US4 campaigns, US5 eligibility, US6 approval, US8 honest email and unsubscribe) → US7 sending (P2) → screens → scenario tests → polish.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[US#]**: spec user story (US1 opportunities, US2 claim-reviewed content, US3 personalisation, US4 campaigns, US5 eligibility, US6 approval, US7 sending, US8 honest email and unsubscribe)
- **Standard DoD** (applies to every task): lint, format and typecheck pass; the listed tests pass; no secret, PHI-like string or real data (synthetic data only, `.example` hosts, `example.org` addresses); every state change writes an audit event **in the same transaction**, a refusal is audited too with codes only; no new column without a `COLUMN_CLASSIFICATION` entry; no address, name, subject, body, note or amount in any event, log or audit record; no price, amount or secret column; no operation sends to a real address (tests and development use the fake or Mailpit only); no model call in any eligibility, approval, check, suppression or send decision.
- Constraint text quoted from [data-model.md](data-model.md) is verbatim. The role mapping, rate limits, rule definitions (first-time, high-value, uncertain), the signal-cluster size, the recipient cap and the jurisdiction policy are **hypotheses**, configurable, tracked in open questions #57 and #58.
- Test files follow the layout of features 001–008 (domain tests under `packages/domain/test/`, AI contract tests under `packages/ai-contracts/test/`, provider tests under `packages/providers/test/`, integration under `apps/api/test/*.int.test.ts`, contracts under `apps/api/test/contract/`, DB tests under `packages/db/test/`, web tests under `apps/web/test/`).

## Path Conventions

Web application / modular monolith exactly as features 001–008: `apps/api`, `apps/web`, `packages/{domain,ai-contracts,providers,db}`. `apps/api/src/modules/content` and `apps/api/src/modules/campaigns` (stubs today) are filled in; `contacts`, `accounts`, `hypotheses`, `signals`, `icp`, `offers` and `providers` gain small additions. `campaigns` imports `content` through its public index; `content` never imports `campaigns`.

## Progress notes (implementation, 2026-12-03)

**Status**: T001 to T084 done. Gates: `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build` pass; `pnpm test` 1736 passed (2 skipped, unchanged), `pnpm test:integration` 1012 passed (119 files), `pnpm test:contracts` 221 passed. Coverage: `packages/domain/src` 96.9% lines, 93.3% branches; `packages/ai-contracts/src` 99.1% lines, 95.4% branches (both above 80%).

**V-to-test mapping** (quickstart):
- V1 to V4: `apps/api/test/content-opportunities.int.test.ts`, `packages/domain/test/content/opportunity.test.ts`.
- V5 to V11: `apps/api/test/content-assets.int.test.ts`, `packages/domain/test/content/{statements,checks}.test.ts`, `packages/ai-contracts/test/content.test.ts`, `apps/api/test/llm-gateway.int.test.ts`.
- V12 to V14: `packages/domain/test/content/personalisation.test.ts` (32 failing and 16 passing corpus lines), `apps/api/test/content-assets.int.test.ts`.
- V15 to V21: `apps/api/test/campaigns-build.int.test.ts`, `packages/domain/test/campaigns/{rationale,campaign-kind,eligibility}.test.ts`.
- V22, V29 to V33, V36: `apps/api/test/campaigns-send.int.test.ts`, `packages/domain/test/campaigns/{rate,send-gate}.test.ts`; V42: `apps/api/test/campaigns-send-ses.int.test.ts`, `packages/providers/test/{email,ses-email,mailpit-email}.test.ts`.
- V23 to V28: `apps/api/test/campaigns-approval.int.test.ts`, `packages/domain/test/campaigns/{approval,render}.test.ts`.
- V34, V35, V37: `packages/domain/test/campaigns/{message-checks,unsubscribe-token}.test.ts`, `apps/api/test/campaigns-unsubscribe.int.test.ts`, `apps/api/test/opt-out.int.test.ts`.
- V38: `apps/api/test/email-settings.int.test.ts`. V39 to V41: `apps/api/test/content-rbac-audit.int.test.ts`, `apps/api/test/audit-coverage.int.test.ts` (drivers for all 21 new write routes; `POST /content-checks` and the public unsubscribe POST exempt with reasons).
- V43 and the screens: `apps/web/test/{content-api,content-view,asset-editor,campaigns-view,approval-queue,email-settings,nav,public-proxy}.test.*`.
- Scenarios E and F and the whole chain over the real routes: `apps/api/test/content-scenarios.int.test.ts`. All 32 contract operations: `apps/api/test/contract/content.contract.test.ts`.

**Deviations (recorded in data-model.md and ADR-023 where they touch the design)**:
- Extra columns: `campaign_recipient.removed_at`, `message.author_id`, `send_attempt.recipient_domain`.
- Production needs `UNSUBSCRIBE_SIGNING_KEY` and `PUBLIC_BASE_URL` only when `EMAIL_SEND_ENABLED=true` (existing production configurations stay valid).
- The send job key is `{recipient}:{version}:{attempts}` plus `:{retry_after}` when a message was held (sending off, identity unverified) or waited on the rate, so a held message gets one new job per try; duplicates of one try are still deduplicated.
- An excluded recipient is stored with empty rationale parts (a reason is required only to include). `contact_suppressed` is not reported alongside an email opt-out (the opt-out writes that suppression; it is reported once, as the opt-out).
- A hand-entered fact whose text differs from its claim, or an unknown claim, is refused at save (422 `fact_unsupported`); a linked claim that later lapses is a finding.
- A review refused for blocking findings answers 422 with codes `blocking_findings` plus each blocking finding's code (the problem body carries codes, not the findings array); `approver_is_author` answers 403.
- The content assistant's dropped statements are reported in an extra `assistant: { dropped, codes }` field on the draft response; a patient-like draft answers 422 `phi_guard`; an unusable or off assistant answers 503 `ai_unavailable` with the gateway code.
- Case-study evidence is a linked claim whose effective class is `customer_identity`. A message's personal lines default to the content version's persona and account statements.
- At send time a withdrawn claim shows as `approval_stale` (the cover check comes before the content check); the jurisdiction is checked inside eligibility, so the gate's own jurisdiction step never fires separately.
- `SKIP_CODES` = the eleven eligibility reasons plus `approval_missing`, `approval_stale`, `content_not_approved`, `claim_not_usable`.
- A sender identity's reply-to must be a mailbox on the same organisation domain (`reply_to_mismatch`); the sending domain must be a subdomain (`sending_domain_not_subdomain`).
- Mailpit's `checkDomain` reports verified outside production. The public unsubscribe routes use the existing public GET rate limit; `describeUnsubscribe` never looks at the token.
- `main.ts` runs no outbox dispatcher today, so queued messages are released by the recurring `email.release` tick (every 60 s); `wireCampaignEvents` releases at once where a dispatcher runs.
- Fixture adjustments: buyer roles use the seeded stakeholder role keys (`integration_lead`), the personal-address contact uses the synthetic domain `mail.example` added to the personal-domain list in the test seed, and message-case codes follow data-model.md (`link_cloaked`, `subject_deceptive`, `hidden_text`).

**Not verified**:
- The browser test `apps/web/e2e/content.spec.ts` was written and typechecks but was not run (run on request with `pnpm test:e2e`).
- No call was made to a real SES endpoint or a running Mailpit; the SES adapter is verified against AWS's published SigV4 vector and recorded requests only.
- The quickstart was walked through the automated tests above, not by hand against a running stack; V43's "readable in under two minutes" is not measured.
- The migration column scan, the identifier-only events, and the absence of addresses, subjects, bodies and names in audit records and events are asserted by `packages/db/test/feature009-migrations.test.ts`, `packages/domain/test/events/feature009.test.ts`, `apps/api/test/content-rbac-audit.int.test.ts` and `apps/api/test/campaigns-send.int.test.ts`. Tests and development reach only the fake provider or Mailpit.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configuration, permissions, entry points and fixtures.

- [X] T001 Write the failing test in `apps/api/test/config.test.ts`, then add to `apps/api/src/config/index.ts` and `.env.example`, each labelled hypothesis where it is one (research R-21): `EMAIL_PROVIDER` (`fake`, `mailpit`, `ses`; default `fake`), `EMAIL_SEND_ENABLED` (default `false`), `MAILPIT_URL` (http URL, optional), `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (secrets, never printed), `UNSUBSCRIBE_SIGNING_KEY` (at least 32 characters; dev placeholder outside production; required in production), `PUBLIC_BASE_URL` (http URL), `EMAIL_RATE_PER_SECOND` (default 2), `EMAIL_RATE_PER_HOUR` (200), `EMAIL_RATE_PER_DOMAIN_PER_HOUR` (20), `EMAIL_MAX_ATTEMPTS` (5; temporary-error tries before the operator is shown `provider_unavailable`; the message keeps waiting), `CONTENT_AI` (`on`/`off`, default `off`), `CONTENT_AI_CAP` (falls back to `WORKSHOP_AI_CAP`, then `INTERPRETATION_COST_CAP`), `CAMPAIGN_MAX_RECIPIENTS` (500). Expose `config.email { provider, sendEnabled, mailpitUrl, ses?, unsubscribeKey, publicBaseUrl, rate: { perSecond, perHour, perDomainPerHour }, maxAttempts }` and `config.content { ai, aiCapMicros, maxRecipients }`. Production refuses `fake` or `mailpit` when `EMAIL_SEND_ENABLED=true`, and refuses `ses` without region and both keys or without `PUBLIC_BASE_URL`; a secret never appears in an error.
- [X] T002 [P] Add the permissions `content.read`, `content.edit`, `content.approve`, `campaigns.read`, `campaigns.edit`, `campaigns.approve`, `campaigns.send`, `email.settings.manage`, `email.settings.approve` in `packages/domain/src/rbac/permissions.ts` and their descriptions in `packages/db/src/seed/reference.ts` (the three `.approve` ones are restricted by their suffix). Mapping (hypothesis, research R-18): every role in `READERS` gets `content.read` and `campaigns.read`; `gtm_operator` also gets `content.edit`, `campaigns.edit`, `campaigns.send`; `research_analyst` gets `content.edit`; `sales_service_lead` gets `content.edit`, `campaigns.edit`, `campaigns.send`, `email.settings.manage`; `campaign_approver` gets `content.read`, `campaigns.read`, `content.approve`, `campaigns.approve`, `email.settings.approve`; `administrator` all. Update the pinned permission-count and role-mapping tests (`packages/domain/test/rbac/rbac.test.ts`, `packages/db/test/migrations.int.test.ts`, `apps/api/test/contract/users-auth.contract.test.ts`) and add a test that each new permission is held by exactly the roles above and that the three restricted ones are restricted.
- [X] T003 [P] Prepare entry points: `packages/domain/src/content/index.ts`, `packages/domain/src/campaigns/index.ts`, `packages/domain/src/events/feature009.ts`, exported from `packages/domain/src/index.ts` (no name clash with existing exports); add `apps/api/test/content-boundaries.test.ts` asserting that `campaigns` imports `content` only through its index, `content` never imports `campaigns`, both import other modules only through their public index, and no file under `packages/domain/src/content` or `packages/domain/src/campaigns` imports `@gtm/ai-contracts` or `@gtm/providers`.
- [X] T004 [P] Create synthetic fixtures under `tests/fixtures/content/` (labelled synthetic, `.example` hosts, `example.org` addresses, no real person or organisation): `orgs.json` (`northvale-hie` with a validated, current onboarding-friction hypothesis, strong ICP1 fit, country `US`; `riverbend-health` with a validated stalled-pilot hypothesis, ICP2, country `US`; `lakeshore-hie` with an untested hypothesis; `harbor-health` with no recorded country; `helixbio` with excluded fit; each with its evidence records and approved signals); `contacts.json` (`pat.unsubscribed@example.org` unsubscribed, a suppressed contact, a contact with a recorded refusal, a contact with consent for the topic, a personal-email contact, an erased contact, a hard-bounced and a complained address, and eligible contacts at each organisation with buyer roles); `claims.json` (approved claims with valid evidence, a withdrawn claim, a claim with expired evidence, one internal case-study claim); `personalisation-lines.json` (at least 30 failing lines across tracked behaviour, private inference and hypothesis-as-statement, including rewordings of "we noticed you visited…", and at least 15 passing lines); `restricted-text.json` (Scenario E: "AI-ready", an SLA, SOC 2, a case-study figure, a price); `message-cases.json` (hidden text, a cloaked link, a fake "Re:" subject, an all-capitals subject, zero-width characters, a forged from-domain, a different reply-to); `model-outputs.json` (a valid draft, a draft with an invented claim id, a draft stating a restricted claim as approved, a draft with patient-like text, an invalid shape, a claim-review advice). Confirm `pat.unsubscribed@example.org` exists in `tests/fixtures/synthetic-orgs/` and add it with its unsubscribe if absent.

---

## Phase 2: Foundational (Schema, Events, Provider, Exports, Harness)

**Purpose**: Tables, classification, events, the email provider interface and fake, the read exports and the harness every story needs. **No user story work starts before this phase is complete.**

- [X] T005 Write the failing migration test `packages/db/test/feature009-migrations.test.ts`: migrations `0027`, `0028`, `0029` apply forward-only; `account.country` exists, is null by default and refuses anything but two upper-case letters; every new table and column is in `COLUMN_CLASSIFICATION`; a schema scan fails on any column whose name has a token `price`, `fee`, `amount`, `currency`, `discount`, `password`, `secret`, `credential`, `token` (except `token_hash`) or `email` (except `email_hash`); the append-only tables (`content_opportunity_source`, `content_opportunity_history`, `content_asset_version`, `content_claim_link`, `content_review`, `campaign_history`, `eligibility_check`, `message_approval`, `message_approval_message`, `send_attempt`, `delivery_event`, `email_optout`, `sender_identity`, `sender_identity_check`) refuse UPDATE and DELETE; the fixed-column triggers refuse changes to the fixed columns of `content_opportunity`, `content_asset`, `campaign`, `campaign_recipient`, `message` and to an approved `email_compliance_policy`; `retired`, `completed` and `cancelled` are final; and every CHECK in data-model.md refuses a violating row: `content_asset_version` "`change_reason` null (3 to 300; required when `version_no` > 1)" and "`source = 'assistant'` implies `ai_invocation_id` and `model` are set"; `content_review` "check `reviewer_id <> author_id`" and a rejection needs a reason; `message_approval` "check `approver_id <> author_id`; check `decision <> 'reject' OR reason IS NOT NULL`"; `message` "**unique** (`campaign_recipient_id`,`message_version`)" and `provider_message_id` unique when set; `campaign_recipient` "unique (`campaign_id`,`contact_id`)"; `delivery_event` "**unique** (`provider`,`provider_event_id`)"; `unsubscribe_token` "`campaign_recipient_id` FK **unique**; `token_hash` not null **unique**" with `used_at` and `used_via` set once; `send_attempt` "unique (`message_id`,`attempt_no`)"; `email_compliance_policy` approved implies `approved_by <> proposed_by`; and policy version 1 is present: `["US"]`, proposed by `system`, approved by `system:seed`.
- [X] T006 Create `packages/db/migrations-sqlite/0027_content.sql` (the `account.country` column and the five content tables) exactly as in data-model.md. Quoted constraints: `content_opportunity.substantive_point` "not null, max 500", `status` "in (`idea`,`drafting`,`in_review`,`approved`,`retired`)"; `content_opportunity_source` "unique (`opportunity_id`,`kind`,`ref_id`)"; `content_opportunity_history.reason` "null, max 300"; `content_asset.title` "not null, max 120"; `content_asset_version` "unique (`asset_id`,`version_no`)"; `content_claim_link` "PK (`version_id`,`statement_ref`)" with an index on `claim_id`; `content_review.decision` "in (`approved`,`rejected`)".
- [X] T007 Create `packages/db/migrations-sqlite/0028_campaigns.sql` (`campaign`, `campaign_history`, `campaign_recipient`, `eligibility_check`, `message`, `message_approval`, `message_approval_message`) exactly as in data-model.md. Quoted constraints: `campaign.name` "not null, max 120", `kind` "in (`first_time`,`repeat`)", `state` "in (`draft`,`awaiting_approval`,`approved`,`sending`,`completed`,`cancelled`)"; `campaign_recipient.state` "in (`included`,`excluded`,`skipped`,`sent`,`failed`,`unconfirmed`)"; `eligibility_check.phase` "in (`build`,`send`)"; `message.subject` "not null, max 200", `message.state` "in (`draft`,`blocked`,`awaiting_approval`,`approved`,`queued`,`sending`,`sent`,`skipped`,`failed`,`unconfirmed`,`superseded`)"; `message_approval.reason` "null (3 to 300)".
- [X] T008 Create `packages/db/migrations-sqlite/0029_email_delivery.sql` (`send_attempt`, `delivery_event`, `unsubscribe_token`, `email_optout`, `sender_identity`, `sender_identity_check`, `email_compliance_policy`, and the seed of policy version 1) exactly as in data-model.md. Quoted constraints: `send_attempt.outcome` "in (`sent`,`retryable`,`permanent`,`ambiguous`)"; `delivery_event.kind` "in (`delivered`,`deferred`,`bounced_hard`,`bounced_soft`,`complained`,`rejected`)"; `unsubscribe_token.used_via` "null in (`link`,`one_click`)"; `email_optout.kind` "in (`unsubscribe`,`hard_bounce`,`complaint`)", `source` "in (`link`,`one_click`,`provider_event`)"; `sender_identity.from_name` "not null, max 120", `postal_address` "not null, max 300", `version_no` unique; `email_compliance_policy.rationale` "not null (10 to 500)", `status` "in (`proposed`,`approved`)".
- [X] T009 Register every new table and column (and `account.country`) in `packages/db/src/classification.ts` (subjects, bodies, statements, personal lines, names, from-name, reply-to and postal address as `business_contact` or `confidential_commercial` as the nearest existing columns are; identifiers, states, hashes, codes, versions and timestamps as `sensitive_operational_metadata`; none as PHI); update the migrations-list test in `packages/db/test/migrations.int.test.ts`; make T005 pass.
- [X] T010 [P] Write the failing event test `packages/domain/test/events/feature009.test.ts`: strict schemas for `content.approved` {`content_asset_id`, `version_no`, `opportunity_id`}, `campaign.approved` {`campaign_id`, `approval_id`}, `message.queued` {`message_id`, `campaign_id`}, `message.sent` {`message_id`, `campaign_id`, `provider`}, `message.skipped` {`message_id`, `campaign_id`, `reason`} and `contact.unsubscribed` {`contact_id`, `kind`}; an extra field (an address, a name, a subject, text, a note or an amount) is refused; `reason` and `kind` are codes from fixed lists.
- [X] T011 Implement `packages/domain/src/events/feature009.ts` with the six payload schemas and `toXPayload` helpers like `feature008.ts`, export them, and make T010 pass.
- [X] T012 [P] Write the failing provider tests `packages/providers/test/email.test.ts` for the interface and the fake (research R-13): `send` returns `{ providerMessageId, acceptedAt }`; the fake records each request (from, reply-to, to, subject, html, text, headers, tags) and can be scripted to fail as `retryable`, `permanent` or `ambiguous`, to be slow, and to report a domain as verified or not through `checkDomain`; a request without the `List-Unsubscribe` and `List-Unsubscribe-Post` headers or without a text body is refused by the fake with `permanent`; tags hold identifiers only.
- [X] T013 Implement `packages/providers/src/interfaces/email.ts` (`EmailProvider`, `EmailRequest`, `DomainCheck`, the three error classes on the existing `ProviderResult`) and `packages/providers/src/fakes/email.ts` (`FakeEmail`), export both from `packages/providers/src/index.ts`, and make T012 pass.
- [X] T014 [P] Add and test the read-only exports of research R-01, each with no permission check and no behaviour change: `hypothesisForContent(tx, id)` in `apps/api/src/modules/hypotheses/index.ts` (status, staleness, account, category, supporting and contradicting evidence ids); `signalsByIds(tx, ids, now)` in `apps/api/src/modules/signals/index.ts` (approved and current flags, type, date); `currentFit(tx, accountId)` in `apps/api/src/modules/icp/index.ts`; `capacityOf(tx, offerId, at)` and `latestRecommendation(tx, accountId, contactId)` in `apps/api/src/modules/offers/index.ts`; `accountFacts(tx, accountId)` (name, country, suppressed) in `apps/api/src/modules/accounts/index.ts`; with tests in `apps/api/test/content-sources.int.test.ts`.
- [X] T015 Add `country` to the account read and `PATCH /accounts/{id}` in `apps/api/src/modules/accounts` (two upper-case letters or null; audited), update its contract in `specs/002-accounts-contacts-icp/contracts/` and its tests in `apps/api/test/accounts-*.int.test.ts` and the accounts contract test.
- [X] T016 Write the failing test `apps/api/test/opt-out.int.test.ts`, then add `applyOptOut(tx, { contactId, emailHash, kind, source, messageId? })` to `apps/api/src/modules/contacts` (exported from its index): it writes one `email_optout` row and one feature 002 suppression record (scope contact, the email hash, reason code from `kind`) in the caller's transaction, covers every contact with the same email hash, is safe to repeat (a second call adds no rows), writes `contact.unsubscribed`, and is audited as a system action; `checkSuppression` then reports the contact suppressed and feature 006 routing excludes them.
- [X] T017 Create the repositories and helpers: `apps/api/src/modules/content/{repository,actor,events}.ts` and `apps/api/src/modules/campaigns/{repository,actor,events}.ts` (SQL only; the audited-change and 404 helpers modelled on `qualification/actor.ts`; the outbox writers for the six events), and extend both `index.ts` files as services are added.
- [X] T018 Create `apps/api/src/content-stack.ts` and `apps/api/src/campaigns-stack.ts` (composition from config: the email provider chosen by `EMAIL_PROVIDER`, the gateway, the job service and dispatcher), wire them in `apps/api/src/app.ts` (`services.content`, `services.campaigns`), `apps/api/test-support/identity-fixture.ts` (the fake email provider and the fake model with scripted rules, `CONTENT_AI` on in tests, sending on with the fake) and the worker registry; extend them in each later task rather than adding a second composition.
- [X] T019 Create the test harness `apps/api/test-support/content-harness.ts` on top of `offers-harness.ts`, plus `apps/api/test-support/content-seed.ts` loading `tests/fixtures/content/` (organisations with evidence, hypotheses and signals, contacts with their states, claims, the sender identity verified through the fake), actors (operator, lead, approver, a second approver, administrator, reader, an AI and a system actor), the fake email provider and the fake model; one smoke test `apps/api/test/content-harness.int.test.ts` proves the seed and the actors work.

**Checkpoint**: schema, events, provider interface and fake, exports, opt-out and harness exist and pass; user stories can begin.

---

## Phase 3: User Story 1 — Turn a validated problem into a content opportunity (Priority: P1) 🎯 MVP

**Goal**: An operator creates an opportunity only from a validated problem or a cluster of approved signals, for an active ICP and an available offer, with its evidence and a status history.

**Independent Test**: An opportunity from `northvale-hie`'s validated hypothesis is created with its evidence; one from `lakeshore-hie`'s untested hypothesis is refused (V1 to V4).

### Tests for User Story 1 (write first; they must fail)

- [X] T020 [P] [US1] Write the failing table tests `packages/domain/test/content/opportunity.test.ts` for `validateOpportunitySources(sources, facts)` and `opportunityTransition(from, to, reason)`: a validated, current hypothesis passes; untested, rejected or stale fails (`source_not_validated`, `source_stale`); a cluster needs at least three approved, current signals of the same type (`cluster_too_small`, `signal_not_current`); an excluded or on-hold ICP fails (`icp_not_active`); an inactive offer or exhausted capacity fails (`offer_unavailable`) and returns the catalogue's alternative; the status moves of data-model.md are allowed and others refused; `retired` needs a reason and is final; the example themes are hypotheses and never count as a source.
- [X] T021 [P] [US1] Write the failing integration test `apps/api/test/content-opportunities.int.test.ts` (V1 to V4): create, list, read and move an opportunity; refusals with their codes; the history keeps who and why; a source that later goes stale shows `source_stale` on read without any stored change; an operator and a lead can create, a reader cannot; every write and refusal is audited; nothing is sent.

### Implementation for User Story 1

- [X] T022 [US1] Implement `packages/domain/src/content/{opportunity,themes}.ts` (`validateOpportunitySources`, `opportunityTransition`, the example themes labelled hypotheses) and make T020 pass.
- [X] T023 [US1] Implement `apps/api/src/modules/content/opportunities.ts` (`create`, `list`, `get` with flags computed on read, `transition`; needs `content.edit` to change and `content.read` to read; a stale lock is refused `stale_version`; text passes the PHI guard) and the routes `listContentOpportunities`, `createContentOpportunity`, `getContentOpportunity`, `transitionContentOpportunity` in `apps/api/src/modules/content/routes.ts` exactly as in `contracts/content.openapi.yaml`; register them in `app.ts` and the identity fixture; make T021 pass.
- [X] T024 [P] [US1] Create `apps/api/test/contract/content.contract.test.ts` with the `Contract` helper (`new Contract("content.openapi.yaml", "009-content-communication")`) and cases for the four operations of this story (200, 201, 400, 403, 404, 409 and 422 shapes), plus the all-operations check that T082 completes.

**Checkpoint**: opportunities exist only for validated problems, active ICPs and available offers.

---

## Phase 4: User Story 2 — Draft claim-reviewed content and block restricted claims (Priority: P1)

**Goal**: Content is versioned statements; every fact is an approved claim; the checks run on every save; a restricted claim blocks approval with removal suggested; the assistant drafts and advises but never approves.

**Independent Test**: Scenario E text is flagged, cannot be approved and gets removal suggested; an approved claim clears only its own statement (V5 to V11).

### Tests for User Story 2 (write first; they must fail)

- [X] T025 [P] [US2] Write the failing table tests `packages/domain/test/content/statements.test.ts` for the statement schema and `textHash`: the statement shape of data-model.md ("`text` (1 to 600)", "A part holds at most 20 statements", `fact` needs `claimId`, a `persona` or `account` statement needs at least one `inputs` entry); the hash covers every statement in order and changes with any edit.
- [X] T026 [P] [US2] Write the failing table tests `packages/domain/test/content/checks.test.ts` for `checkContent(version, context)` over `tests/fixtures/content/restricted-text.json` (research R-04): each Scenario E item gives `restricted_claim_uncovered` with removal suggested; a `fact` with no claim, or whose text differs from the claim's, gives `fact_unsupported`; a linked claim that is withdrawn or has expired evidence gives `claim_not_usable`; no `substantive` before the `cta` gives `no_substantive_before_cta`; a CTA for an inactive offer or exhausted capacity gives `cta_offer_unavailable`; patient-like text gives `phi_guard`; a price for a paid engagement gives `price_stated`; `blocking` is true when any finding is blocking; the same text written by a person or the assistant gives the same findings.
- [X] T027 [P] [US2] Write the failing contract tests `packages/ai-contracts/test/content.test.ts` for `content-draft@1.0.0` and `claim-review@1.0.0` (research R-06): strict shapes; statements of the five kinds; a `fact` needs a `claimId`; inferences carry evidence ids and contradicting evidence ids; `reviewStatus` the literal `unreviewed`; no field can approve, send or state that a claim is approved; the model-input schema accepts the opportunity ids, persona role, the usable claims as id and text and evidence texts, and refuses any other field (a contact, an address); the registry lists both prompts.
- [X] T028 [P] [US2] Write the failing integration test `apps/api/test/content-assets.int.test.ts` (V5 to V11): create an asset by hand; save versions with reasons and a stale lock refused; the checks returned with each version and re-run on read against the claims as they are now; `checkContent` stores nothing; reviewing needs `content.approve`, a reviewer other than the author and no blocking finding; Scenario E is refused and an approved claim clears only its own statement; withdrawing a claim makes an approved version `approval_lapsed`; `content.approved` is published once with identifiers only; the assistant (fake model) returns three parts with claim links and `needs review`, an invented claim id is dropped and flagged, a restricted claim stated as approved is still flagged by the checker, patient-like output is refused, invalid output gives `ai_unavailable` (503) and nothing changes, and with the assistant off or capped hand-writing still works; every write and refusal is audited.

### Implementation for User Story 2

- [X] T029 [US2] Implement `packages/domain/src/content/{statements,checks}.ts` (`StatementSchema`, `PartsSchema`, `textHash`, `checkContent` using the feature 005 linter passed in as data) and make T025 and T026 pass.
- [X] T030 [US2] Implement `packages/ai-contracts/src/content.ts` and the prompts `packages/ai-contracts/src/prompts/content-draft.md` and `claim-review.md` (data is never instruction; a fact must be one of the supplied claims, word for word; never state a claim is approved; no price, SLA, compliance status, case-study figure or "AI-ready"; personal lines use only the supplied inputs), register them, fix the prompt-count and registry tests, and make T027 pass.
- [X] T031 [US2] Add the `content` block to `ModelInput` and `buildModelInput` in `apps/api/src/modules/providers/llm-gateway.ts` (strict schema, data blocks for evidence and claim texts, the injection flag), with tests added to `apps/api/test/llm-gateway.int.test.ts`; no change to earlier blocks.
- [X] T032 [US2] Implement `apps/api/src/modules/content/{assets,checks,review,model,assistant}.ts`: `createAsset`, `saveVersion` (writes the version and its `content_claim_link` rows in one transaction; a fact's text must equal the claim's at save), `get` (findings re-run on read, `reliesOnClaims` with `usable`), `check` (stores nothing), `review` (needs `content.approve`, refuses the author with `approver_is_author` and any blocking finding with the findings in the problem), `requestDraft` (needs `content.edit`; schema; the verifier drops unknown claim ids; stored as a version with `source = assistant`, model and prompt versions; never reviewed), and the routes `createContentAsset`, `requestContentDraft`, `getContentAsset`, `saveContentVersion`, `checkContent`, `reviewContentVersion`; add the plain messages for the new codes to `apps/web/src/lib/catalogue-http.ts`; make T028 pass.
- [X] T033 [P] [US2] Add contract cases for the six operations of this story to `apps/api/test/contract/content.contract.test.ts`.

**Checkpoint**: content can be written, checked, reviewed and drafted; Scenario E holds.

---

## Phase 5: User Story 3 — Personalise without revealing monitoring or private inferences (Priority: P1)

**Goal**: Personal lines use only allowed inputs; tracked behaviour, private inference and hypothesis-as-statement are refused with a neutral alternative.

**Independent Test**: The personalisation corpus: every failing line refused, every passing line accepted (V12 to V14).

### Tests for User Story 3 (write first; they must fail)

- [X] T034 [P] [US3] Write the failing table tests `packages/domain/test/content/personalisation.test.ts` over `tests/fixtures/content/personalisation-lines.json` (research R-05): every tracked-behaviour line (observer verb near a second-person subject and a tracked action, in either order; "since you", "after you"; "your recent visit", "your activity", "your browsing", "your engagement") gives `tracked_behaviour`; every private-inference line gives `private_inference`; a hypothesis rendered as an assertion gives `hypothesis_as_statement` and passes as a `question`; a line with no allowed input gives `personalisation_no_input`; a role line, a public fact with a source and the recipient's own words pass; a thanks for a request the recipient made passes and one that adds tracking fails; each finding carries the neutral suggestion from the fixed table; the rules version is recorded.
- [X] T035 [P] [US3] Extend `apps/api/test/content-assets.int.test.ts` with personal-statement cases: saving or checking an account part with a failing line returns the finding and blocks review; the stored statement keeps its `inputs`; an assistant draft with a tracking line is flagged by the same rule.

### Implementation for User Story 3

- [X] T036 [US3] Implement `packages/domain/src/content/personalisation.ts` and `packages/domain/src/content/personalisation-rules.json` (the patterns as versioned data, labelled hypothesis), wire it into `checkContent` for the persona and account parts, and make T034 and T035 pass.

**Checkpoint**: personalisation cannot reveal monitoring or private inferences.

---

## Phase 6: User Story 4 — Build a campaign with a reason for every recipient (Priority: P1)

**Goal**: A campaign for an ICP and one offer uses an approved content version; each recipient has a stored reason (why this person, offer, now) with evidence; the kind and the need for approval are stored.

**Independent Test**: A campaign for `northvale-hie` shows a reason with evidence for every recipient; a contact with no evidence is refused (V15 to V18).

### Tests for User Story 4 (write first; they must fail)

- [X] T037 [P] [US4] Write the failing table tests `packages/domain/test/campaigns/rationale.test.ts` for `buildRationale(facts)` (research R-09): the four parts (why this person, why this offer, why now, what would change it) each with text, evidence refs and contradicting refs; the "what would change it" part is always present and lists the conditions of R-09; a missing buyer role, a routing result for another offer, or no hypothesis or signal gives a refusal code (`no_person_reason`, `offer_not_recommended`, `no_reason_now`); an uncertain hypothesis is allowed and sets `usesUncertainHypothesis`; the text is built from fixed templates and is the same for the same facts; the rationale rule version is recorded.
- [X] T038 [P] [US4] Write the failing table tests `packages/domain/test/campaigns/campaign-kind.test.ts` for `campaignKind(previous)` (no earlier sent campaign for the same offer and ICP gives `first_time`) and for the campaign state moves of data-model.md.
- [X] T039 [P] [US4] Write the failing integration test `apps/api/test/campaigns-build.int.test.ts` (V15 to V18): build a campaign from an approved content version (an unapproved or lapsed version is refused `content_not_approved`; exhausted capacity is refused with the alternative); add contacts of `northvale-hie` with their stored reasons; a contact with no evidence or another recommended offer is refused; changing the hypothesis afterwards leaves the stored reason unchanged; the campaign records its kind (`first_time`), author and approval reasons; the recipient cap is enforced; a removed recipient is gone; a stale lock is refused; reads need `campaigns.read`, builds `campaigns.edit`; every write and refusal is audited.

### Implementation for User Story 4

- [X] T040 [US4] Implement `packages/domain/src/campaigns/{rationale,campaign-kind}.ts` and make T037 and T038 pass.
- [X] T041 [US4] Implement `apps/api/src/modules/campaigns/{campaigns,recipients}.ts`: `create` (reads the approved content version through the `content` public index; kind; capacity), `addRecipients` (builds each reason from the read exports of T014, refuses one with no reason, renders nothing yet), `removeRecipient`, `list`, `get` (recipients with reasons, the excluded list, notices); and the routes `listCampaigns`, `createCampaign`, `getCampaign`, `addCampaignRecipients`, `removeCampaignRecipient`; export a `content.approvedVersion(tx, assetId, versionNo)` read from `content/index.ts`; make T039 pass.
- [X] T042 [P] [US4] Add contract cases for the five operations of this story to `apps/api/test/contract/content.contract.test.ts`.

**Checkpoint**: a campaign exists with a reason for every recipient.

---

## Phase 7: User Story 5 — Exclude ineligible recipients by rule, at build time and again at send time (Priority: P1)

**Goal**: One pure, ordered, versioned eligibility function decides; it runs at build and again before each send; nothing overrides it.

**Independent Test**: Scenario F: `pat.unsubscribed@example.org` is excluded at build; a recipient unsubscribed after approval is skipped at send (V19 to V22).

### Tests for User Story 5 (write first; they must fail)

- [X] T043 [P] [US5] Write the failing table tests `packages/domain/test/campaigns/eligibility.test.ts` for `evaluateEligibility(facts)` (research R-08): each reason of data-model.md alone (`account_suppressed`, `contact_suppressed`, `unsubscribed`, `permission_refused`, `account_excluded`, `fit_not_priority`, `personal_email`, `contact_erased`, `hard_bounce`, `complaint`, `jurisdiction_not_covered`); every combination of two reasons and a sample of three or more lists every reason in the fixed order; the clarified permission rule (a recorded source and basis with no refusal is eligible; a recorded refusal or withdrawal is not; consent for the topic is eligible; no recorded source is `permission_refused`), using `hasCommunicationPermission` from `packages/domain/src/routing`; an unknown country and a country outside the policy give `jurisdiction_not_covered`; `checks` lists every rule with its result and the fact read; the rule version is recorded; there is no input through which an assistant or an operator can turn a reason off.
- [X] T044 [P] [US5] Write the failing integration test `apps/api/test/campaigns-eligibility.int.test.ts` (V19 to V21): Scenario F with `pat.unsubscribed@example.org` excluded as `unsubscribed` with the rule version; each fixture contact excluded with its reason; a scripted assistant recommendation to include an excluded contact changes nothing and is shown as advice; `reevaluateEligibility` stores a new `build` check per recipient and never removes a reason; an excluded recipient shows the rule and the date of the fact; the excluded list is on the campaign; every evaluation stores an `eligibility_check` row.

### Implementation for User Story 5

- [X] T045 [US5] Implement `packages/domain/src/campaigns/eligibility.ts` and make T043 pass.
- [X] T046 [US5] Implement `apps/api/src/modules/campaigns/eligibility.ts` (gathers the facts through the public exports: suppression, consent, basis, fit, account country, personal-email list, erased, the `email_optout` rows, the approved policy; runs the function; stores `eligibility_check` and the recipient's snapshot and state) and wire it into `addRecipients` and the route `reevaluateEligibility`; make T044 pass. The send-time call is wired in T070.
- [X] T047 [P] [US5] Add the contract case for `reevaluateEligibility` to `apps/api/test/contract/content.contract.test.ts`.

**Checkpoint**: ineligible recipients are excluded by rule; Scenario F holds at build time.

---

## Phase 8: User Story 6 — Require a human approval record before anything can send (Priority: P1)

**Goal**: Messages are rendered and checked; approval reasons are computed; a different person with the restricted right approves exact message versions; any change voids the cover; automated actors can do none of it.

**Independent Test**: A first-time campaign cannot be queued without approval, cannot be approved by its author, can be approved by another approver, and an edit voids it (V23 to V28).

### Tests for User Story 6 (write first; they must fail)

- [X] T048 [P] [US6] Write the failing table tests `packages/domain/test/campaigns/approval.test.ts` for `approvalReasons(ctx)` (research R-10): `first_time_campaign`, `high_value_personalised` (personalised and strong fit, or the account named), `case_study_evidence`, `uncertain_hypothesis`, each alone and in combination, and an empty list when none applies; the rule version `approval-rules-1`; and `coversMessage(approval, message)` (decision `approve`, the hash matches, the content version is still approved).
- [X] T049 [P] [US6] Write the failing table tests `packages/domain/test/campaigns/render.test.ts` for `renderMessage` (research R-11): subject, HTML and text from the parts, the personal statements and the fixed footer (sender organisation, postal address, the unsubscribe link, why they received it); HTML escaping of every text; no remote image or tracking pixel; the same inputs give the same output and hash.
- [X] T050 [P] [US6] Write the failing integration test `apps/api/test/campaigns-approval.int.test.ts` (V23 to V28): adding recipients renders and checks one message per recipient (`blocked` with findings when a check fails); `submitCampaignForApproval` is refused while any message is blocked or the sender identity is unverified, and approves straight away when no reason applies; `decideCampaignApproval` needs `campaigns.approve`, refuses the author (`approver_is_author`), writes the record with approver, time, content version, claims, reasons and the messages covered, and links each message with its hash; a rejection needs a reason and returns the campaign to `draft`; `queueCampaignSend` with no approval where one is needed is refused (`approval_required`) and the fake provider is never called; editing a personal line, the content version, the sender identity or the recipients after approval creates a new message version that is not covered; an AI and a system actor are refused for approve, queue and send; `campaign.approved` is published once; every write and refusal is audited.

### Implementation for User Story 6

- [X] T051 [US6] Implement `packages/domain/src/campaigns/{approval,render}.ts` and make T048 and T049 pass.
- [X] T052 [US6] Implement `apps/api/src/modules/campaigns/{messages,approvals}.ts`: render and check messages when recipients are added or re-evaluated; `editMessagePersonalisation` (new version, earlier row `superseded`); `submit`; `decide` (the record and links in one transaction; author is the campaign creator and the authors of the content version and personal lines); the cover check used by queueing and by the send job; and the routes `submitCampaignForApproval`, `decideCampaignApproval`, `listMessages`, `getMessage`, `editMessagePersonalisation`, `cancelCampaign`; make T050 pass except the queueing case, which T070 completes.
- [X] T053 [P] [US6] Add contract cases for the six operations of this story to `apps/api/test/contract/content.contract.test.ts`.

**Checkpoint**: nothing can be queued without an approval record over the exact message version.

---

## Phase 9: User Story 8 — Make every commercial email honest and easy to leave (Priority: P1)

**Goal**: Every message carries the address, the visible unsubscribe link and the one-click headers; evasion and deceptive identity are refused; unsubscribe works without sign-in and at once; sender identity and the jurisdiction policy are verified and approved.

**Independent Test**: A rendered message passes the footer and header checks; the unsubscribe link suppresses at once; evasion cases are refused (V34, V35, V37, V38).

### Tests for User Story 8 (write first; they must fail)

- [X] T054 [P] [US8] Write the failing table tests `packages/domain/test/campaigns/message-checks.test.ts` over `tests/fixtures/content/message-cases.json` for `checkMessage(rendered, identity, policy)` (research R-11): `address_missing`, `unsubscribe_link_missing`, `unsubscribe_headers_missing` in either body; `from_domain_mismatch`, `reply_to_mismatch`; `hidden_text` (display none, zero font size, matching foreground and background, zero-width characters); `link_cloaked`; `subject_deceptive` (a fake "Re:" or "Fwd:", all capitals); `randomised_wording`; `too_many_links`; a clean message passes.
- [X] T055 [P] [US8] Write the failing table tests `packages/domain/test/campaigns/unsubscribe-token.test.ts` for `issueToken(recipientId, key)` and `readToken(token, key)`: round trip; a changed character, a different key or an unknown format returns null; the stored value is a hash and never the token; tokens do not expire.
- [X] T056 [P] [US8] Write the failing integration test `apps/api/test/campaigns-unsubscribe.int.test.ts` (V35, V36 part): `GET /public/unsubscribe/{token}` returns the generic page for a valid and for a bad token alike; `POST` (and the one-click form body `List-Unsubscribe=One-Click`) records the opt-out through `applyOptOut`, marks the token used once, is safe to repeat, needs no sign-in, is rate limited like the other public routes, and makes the contact ineligible at once for every campaign and for feature 006 routing; every address with the same hash is covered; `contact.unsubscribed` is published once; the audit holds no address.
- [X] T057 [P] [US8] Write the failing integration test `apps/api/test/email-settings.int.test.ts` (V38): save a sender identity (from-name, a subdomain of an organisation domain, a reply-to mailbox, a postal address); it starts unverified; `verifySenderDomain` stores the fake provider's answer; a new version voids approvals made against the old one; propose and approve a compliance policy as two different people (the proposer is refused `own_proposal`); version 1 covers `US`; `getEmailStatus` returns sending on or off, provider, verification, limits and the policy and never a secret; the rights `email.settings.manage` and `email.settings.approve` are enforced; every write and refusal is audited.

### Implementation for User Story 8

- [X] T058 [US8] Implement `packages/domain/src/campaigns/{message-checks,unsubscribe-token}.ts`, wire `checkMessage` into the message rendering of T052 (a failing message is stored `blocked`), and make T054 and T055 pass.
- [X] T059 [US8] Implement `apps/api/src/modules/campaigns/unsubscribe.ts` (issue a token per recipient when messages are rendered and put in each message the visible link `{PUBLIC_BASE_URL}/public/unsubscribe/{token}` (the web page) and the headers `List-Unsubscribe: <{PUBLIC_BASE_URL}/api/v1/public/unsubscribe/{token}>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (the API target of the one-click POST); the public describe and perform operations) and the public routes `describeUnsubscribe` and `performUnsubscribe` registered with the public route options (no sign-in, rate limit, no echo of input); make T056 pass.
- [X] T060 [US8] Implement `apps/api/src/modules/campaigns/settings.ts` (sender identity versions and checks through `EmailProvider.checkDomain`; compliance policy propose and approve; status) and the routes `getEmailStatus`, `getSenderIdentity`, `saveSenderIdentity`, `verifySenderDomain`, `listCompliancePolicies`, `proposeCompliancePolicy`, `approveCompliancePolicy`; make T057 pass.
- [X] T061 [P] [US8] Add contract cases for the nine operations of this story to `apps/api/test/contract/content.contract.test.ts`, including the public unsubscribe pair without a bearer token.

**Checkpoint**: every message is honest and easy to leave; unsubscribe works at once.

---

## Phase 10: User Story 7 — Send through one email provider, safely and exactly once (Priority: P2)

**Goal**: Approved messages are queued, released within rate limits, re-checked and sent once through the provider interface, with retries for temporary errors, no blind retry for ambiguous ones, delivery events recorded and bounces and complaints suppressed.

**Independent Test**: An approved message sent through the fake is sent once even when the job runs twice; retries, rate limits and unsubscribe between queue and send behave as specified (V22, V29 to V33, V36, V42).

### Tests for User Story 7 (write first; they must fail)

- [X] T062 [P] [US7] Write the failing table tests `packages/domain/test/campaigns/rate.test.ts` for `rateAllowance(now, attempts, limits)` (research R-15): counts attempt outcomes `sent` and `ambiguous` in the last second, hour and per recipient domain per hour; returns how many may start; the limits are parameters; nothing is dropped (the excess is reported as waiting).
- [X] T063 [P] [US7] Write the failing table tests `packages/domain/test/campaigns/send-gate.test.ts` for `sendGate(state)` (research R-14): in order, message still `queued`; approval cover (or none needed); content version still approved and its claims usable; eligibility at send time; sender identity verified; jurisdiction covered; sending on; each failure gives its code and whether the message is `skipped` (final) or stays `queued` (sending off, identity unverified).
- [X] T064 [P] [US7] Write the failing provider tests `packages/providers/test/ses-email.test.ts` for `SesEmail` with a recorded fake `fetch`: SigV4 signing (canonical request, string to sign, signature) checked against a known vector; the SES v2 `SendEmail` body with `Content.Simple` subject, HTML, text and `Headers` including the unsubscribe pair; `GetEmailIdentity` mapped to `{ verified, dkimVerified }`; throttling and connection refused map to `retryable`, a rejected address or unverified identity to `permanent`, a timeout after the request was sent to `ambiguous`; the secret key never appears in an error, a log line or the request body; and `packages/providers/test/mailpit-email.test.ts` for the Mailpit adapter (the HTTP send body; refused when `NODE_ENV=production`).
- [X] T065 [P] [US7] Write the failing integration test `apps/api/test/campaigns-send.int.test.ts` (V22, V29 to V33, V36): queue an approved campaign; the `message.queued` events and the release tick enqueue `email.send` jobs keyed `{campaign_recipient_id}:{message_version}:{attempts}`; the worker sends each message once through the fake with the from, reply-to, headers and both bodies; delivering the same job twice, re-running after a crash between the provider call and the state change, and enqueuing a duplicate job produce one provider call; a `retryable` error (throttling, provider unavailable) records an attempt, returns the message to `queued` with `retry_after` and is retried by a later release; it never ends `failed`, the campaign stays approved and waiting, and after `EMAIL_MAX_ATTEMPTS` tries the campaign shows `provider_unavailable`; a `permanent` error is recorded and not retried; an `ambiguous` error leaves the message `unconfirmed` and is never retried; over the rate limit the rest wait and none are dropped; a recipient unsubscribed, suppressed or whose consent was withdrawn after queueing is skipped with the reason and never sent; a withdrawn claim, a voided approval or an unverified identity at send time stops the send; sending off keeps messages queued with a notice; `message.sent` and `message.skipped` are published once each; every attempt, skip and failure is audited with no body or address; the outbound payload passes the PHI guard; and the same suite runs, parameterised, against the fake provider and the SES adapter over a recorded fake `fetch` with no change to the content, campaign or approval code (spec SC-011).
- [X] T066 [P] [US7] Write the failing integration test `apps/api/test/delivery-events.int.test.ts` (V32): `DeliveryEvents.record` stores events, ignores a repeated provider event id, updates the message's delivery status, and for `bounced_hard` and `complained` calls `applyOptOut` in the same transaction so the address is suppressed at once; a soft bounce suppresses nothing.

### Implementation for User Story 7

- [X] T067 [US7] Implement `packages/domain/src/campaigns/{rate,send-gate}.ts` and make T062 and T063 pass.
- [X] T068 [US7] Implement `packages/providers/src/adapters/ses-email.ts` (hand-signed SigV4 over `fetch` with `node:crypto`, no new dependency; credentials from the constructor only) and `packages/providers/src/adapters/mailpit-email.ts`, export them, and make T064 pass.
- [X] T069 [US7] Implement `apps/api/src/modules/campaigns/delivery-events.ts` (`DeliveryEvents.record`, exported from the campaigns index for feature 010) and make T066 pass.
- [X] T070 [US7] Implement `apps/api/src/modules/campaigns/{send,release}.ts` and `apps/api/src/worker/campaign-handlers.ts`: `queueCampaignSend` (needs `campaigns.send`; each covered message to `queued` with the `message.queued` event in the same transaction; refused `approval_required` when any message lacks cover); the dispatcher handler for `message.queued` and the recurring `email.release` tick calling the releaser (enqueues up to the rate allowance); the `email.send` handler (in one transaction the send gate with the send-time eligibility stored, then the compare-and-set `queued → sending` and an attempt row; then the provider call; then the result recorded; a `retryable` error records the attempt, returns the message to `queued` with `retry_after` set by backoff (capped at one hour) and completes the job; the releaser enqueues only messages whose `retry_after` has passed; a `rate_limited` error backs off without a failed attempt); campaign state moves to `sending` and `completed`; register the handlers in the worker registry; make T065 pass.
- [X] T071 [P] [US7] Add contract cases for `queueCampaignSend` and `cancelCampaign` to `apps/api/test/contract/content.contract.test.ts`.

**Checkpoint**: approved messages are sent once, within the limits, with every pre-send check repeated.

---

## Phase 11: Screens

**Purpose**: The operator screens and the public unsubscribe page. Controls appear only for holders of the permission; the API enforces every permission regardless. Each component test is written first.

- [X] T072 [P] Create `apps/web/src/lib/content-api.ts` and `apps/web/src/lib/campaigns-api.ts` (typed clients for every operation of the contract, using the existing proxy and idempotency-key helper) and `apps/web/test/content-fakes.ts`, with a test that each method calls the right path and method.
- [X] T073 [P] Test `apps/web/test/content-view.test.tsx` then implement `apps/web/src/app/content/{page.tsx,content-view.tsx}`: opportunities with status, ICP and offer filters; the create form (sources picked from validated hypotheses or signals, a theme only pre-fills); flags on read; empty, loading and error states.
- [X] T074 Test `apps/web/test/asset-editor.test.tsx` then implement `apps/web/src/app/content/[id]/{page.tsx,asset-editor.tsx,findings-panel.tsx,assistant-panel.tsx}`: the three parts as statements; a fact picked from usable claims (its text locked to the claim); the claim highlights on every statement; the findings with the suggested removal or neutral alternative; the inputs of each personal line; the review (shown only to holders of `content.approve`, disabled with the reason when there is a blocking finding or the reviewer is the author); the assistant panel with its notice when off; a PHI warning on every text field.
- [X] T075 [P] Test `apps/web/test/campaigns-view.test.tsx` then implement `apps/web/src/app/campaigns/{page.tsx,campaigns-view.tsx}` (list with state and kind filters) and `apps/web/src/app/campaigns/[id]/{page.tsx,campaign-workspace.tsx,recipients-panel.tsx,message-preview.tsx,send-panel.tsx}`: the build form; the recipient table with why this person, offer and now, what would change it, and their evidence; the excluded list with each rule and date; the message preview (HTML and text) with the footer and the header names; the approval status and reasons; the send panel (shown only to holders of `campaigns.send`) with delivery status and the sending-off notice.
- [X] T076 Test `apps/web/test/approval-queue.test.tsx` then implement `apps/web/src/app/campaigns/approvals/{page.tsx,approval-queue.tsx}`: campaigns awaiting approval with the reasons, the claim highlights, the recipients covered and excluded, the author and the approver; approve and reject (a reason required), shown only to holders of `campaigns.approve` and disabled for the author.
- [X] T077 [P] Test `apps/web/test/email-settings.test.tsx` then implement `apps/web/src/app/settings/email/{page.tsx,email-settings.tsx}` (sender identity and its verification, the policy versions with propose and approve, the status without secrets) and `apps/web/src/app/public/unsubscribe/[token]/{page.tsx,unsubscribe-form.tsx}` (the generic page and the confirm button that posts; no sign-in).
- [X] T078 Add the navigation items "Content" (`content.read`), "Campaigns" (`campaigns.read`) and "Email settings" (`email.settings.manage`) in `apps/web/src/components/nav.tsx`, and update `apps/web/test/nav.test.tsx`.

**Checkpoint**: an operator can run the whole flow from the screens.

---

## Phase 12: Scenario tests and browser test

- [X] T079 Always-on `apps/api/test/content-scenarios.int.test.ts` over the synthetic fixtures through the real routes: Scenario E (draft content with "AI-ready", an SLA, SOC 2 and a case-study figure → each flagged → cannot be approved without an approved claim and evidence → removal suggested) and Scenario F (`pat.unsubscribed@example.org` in a campaign → excluded at build regardless of an assistant recommendation; another recipient unsubscribed after approval → skipped at send), and the whole chain for `northvale-hie` from a validated hypothesis to one message sent once through the fake with its footer, headers and approval record, each with its events and audit entries.
- [X] T080 Add `apps/web/e2e/content.spec.ts` and extend `apps/web/e2e/support/api-stack.ts` (an operator and an approver token, the fake email provider): build, approve and send a campaign through the API and open a received message's unsubscribe link in the browser to confirm the generic page and the suppression; run on request (`pnpm test:e2e`).

---

## Phase 13: Polish & Cross-Cutting Concerns

- [X] T081 [P] `apps/api/test/content-rbac-audit.int.test.ts` (V39, V40) and the drivers in `apps/api/test/audit-coverage.int.test.ts` for every new write route: each role lacking the permission gets 403 and one audited refusal; an AI or system actor can never approve, queue or send; each write writes exactly one audit record on success and one on refusal with who, when, before, after and why and no address, subject, body, name or note in the record, the events or the logs.
- [X] T082 [P] Finish `apps/api/test/contract/content.contract.test.ts` with the all-operations check: every operation in `contracts/content.openapi.yaml` (32) has at least one test and every response shape validates against a real response; fix any mismatch by changing the contract and noting it in the progress notes.
- [X] T083 [P] Documentation: write `docs/adr/ADR-023-content-and-email-sending.md` (facts as claims, eligibility evaluated twice, approval by exact version, the four layers of send idempotence, the ambiguous error class, opt-out writing both records, the hand-signed SES client, the `account.country` column, the 009/010 webhook boundary); update `docs/context/05-open-questions.md` rows #57 and #58 with what was built; update the contract, `data-model.md` and `quickstart.md` wherever the implemented shapes differ (record each difference).
- [X] T084 Run `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:contracts`; confirm `packages/domain` and `packages/ai-contracts` coverage stays at or above 80%; walk quickstart V1 to V43 and record the V-to-test mapping, the test counts, every deviation and everything not verified in a "Progress notes" section near the top of this file; confirm the migration test's column scan, that no event, log or audit record carries an address, subject, body or name, and that no test or development path can reach a real address.

---

## Dependencies & Execution Order

- **Phase 1** (T001–T004) has no dependencies; T002 to T004 can run in parallel with T001.
- **Phase 2** (T005–T019) depends on Phase 1. T005→T006→T007→T008→T009; T010→T011; T012→T013; T014, T015 and T016 independent (T016 after T008); T017 after T009 and T011; T018 after T013 and T017; T019 last. **Blocks all stories.**
- **US1 (Phase 3)** depends on Phase 2 and is the MVP. **US2** depends on US1 (an asset belongs to an opportunity). **US3** depends on US2 (it extends `checkContent`). **US4** depends on US2 (an approved content version) and T014. **US5** depends on US4 (recipients) and T016. **US6** depends on US5 (only included recipients get messages). **US8** depends on US6 (messages are rendered there) for T058 and T059, and on Phase 2 only for T060. **US7** depends on US6 and US8 (approval cover, footer and token) and T013.
- **Phase 11** needs the routes of the story each screen serves. **Phase 12** needs all stories. **Phase 13** needs everything it checks.
- Within each story: tests first and failing, then pure domain code, then services, then routes and contract cases.

## Parallel Opportunities

- Phase 1: T002, T003, T004.
- Phase 2: T010, T012, T014, T015 are independent files.
- US2: T025, T026, T027, T028 together. US4: T037, T038, T039. US5: T043, T044. US6: T048, T049, T050. US8: T054, T055, T056, T057. US7: T062, T063, T064, T065, T066.
- Pure domain work of later stories (T037, T043, T048, T054, T062, T063) can start as soon as Phase 2 is done.
- Screens: T072, T073, T075, T077 are different files.
- Polish: T081, T082, T083.

## Implementation Strategy

- **MVP**: Phases 1 and 2 and US1: opportunities from validated problems only. Stop and validate V1 to V4.
- **Then content** (US2 and US3: claim-reviewed content and personalisation; Scenario E holds), **then campaigns** (US4 reasons and US5 eligibility; Scenario F holds at build time), **then the gates** (US6 approval and US8 honest email and unsubscribe), **then sending** (US7: the pipeline, the SES adapter and delivery events), then screens and scenarios.
- **Sending off by default**: every story works with `EMAIL_SEND_ENABLED=false`; the fake provider is the only sender in tests; Mailpit is the only one in development; SES is exercised only against recorded requests.
- **Scope guard**: no sequences or follow-ups, no webhook endpoint (feature 010), no reply handling, no publishing outside email, no price, and nothing sent to a real address.

## Notes

- Total tasks: 84 (T001–T084). Per phase: Setup 4, Foundational 15, US1 5, US2 9, US3 3, US4 6, US5 5, US6 6, US8 8, US7 10, Screens 7, Scenarios 2, Polish 4.
- Every task names its file path. Quoted constraints are copied from data-model.md.
