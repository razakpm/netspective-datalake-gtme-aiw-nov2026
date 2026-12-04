---
description: "Task list for Feature 010 — Engagement and Reply Intelligence"
---

# Tasks: Engagement and Reply Intelligence

**Input**: Design documents from `/specs/010-engagement-reply-intelligence/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

## Progress notes (implementation, 2026-12-04)

**Status**: all 62 tasks done. Gates on 2026-12-04: `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build` clean; `pnpm test` 1,923 passed (2 skipped), `pnpm test:integration` 1,072 passed, `pnpm test:contracts` 227 passed; web 360 passed. Coverage: `packages/domain/src` 97.3 % of lines, `packages/ai-contracts/src` 99.2 %. All 21 operations of `contracts/engagement.openapi.yaml` have a conforming real response.

**Quickstart V to tests** (under `apps/api/test/` unless stated):

| V | Test |
|---|---|
| V1, V2, V5 | `webhooks-ingress.int.test.ts`, `webhooks-process.int.test.ts` (V1), `engagement-scenarios.int.test.ts` (duplicate) |
| V3, V4, V6, V7, V11, V12 | `webhooks-ingress.int.test.ts`; `packages/domain/test/webhooks/verify.test.ts`; `packages/providers/test/certificates.test.ts`; `engagement-scenarios.int.test.ts` (invalid signature over HTTP) |
| V8, V9, V10 | `webhooks-process.int.test.ts` |
| V13 to V17 | `replies-optout.int.test.ts`; `packages/domain/test/replies/{mime,new-text,unsubscribe,match}.test.ts`; `engagement-scenarios.int.test.ts` ("please remove me" with the assistant off) |
| V18 to V25 | `replies-classify.int.test.ts`; `packages/ai-contracts/test/replies.test.ts`; `packages/domain/test/replies/verify-extracts.test.ts`; `llm-gateway.int.test.ts` (reply block) |
| V26, V27 | `engagement-history.int.test.ts`; `packages/domain/test/engagement/weights.test.ts` (opens below replies, forms and attendance) |
| V28 to V34 | `reply-drafts.int.test.ts` (its own V numbering follows tasks T047); `engagement-scenarios.int.test.ts` (the whole chain over HTTP) |
| V35 | `reply-extracts.int.test.ts` |
| V36 | `engagement-retention.int.test.ts` |
| V37 | `engagement-rbac-audit.int.test.ts`, `audit-coverage.int.test.ts` (drivers for every new write route; the public ingress exempt) |
| V38 | Not measured: SC-009 (triage in under two minutes) is a screen design goal. |

**Deviations** (recorded in `data-model.md` "Implementation notes" where they touch the data):

- The composition file is `apps/api/src/replies-stack.ts` (feature 006 owns `engagement-stack.ts`); the engagement panel lives at `apps/web/src/app/accounts/[id]/workspace/engagement-panel.tsx`, mounted on the account workspace (the account page).
- `inbound_reply.message_id_header` and `reply_draft.retry_after` were added; `email_optout.contact_id` is nullable (an opt-out from an address that is not a contact is kept on the address alone and announces no contact event).
- An oversized inbound reply is verified on the full body and handled at intake (the delivery row keeps no content and is `ignored`); a held reply also removes the raw copy of its delivery.
- The PHI hold on replies was built with US2 (not stubbed until US3).
- A failed verification is stored under a delivery id of its own (`failed:<uuid>`), so a forged copy cannot block the genuine delivery.
- A reply is answered to the matched recipient's business address (to confirm, open question #59); the draft `refusal` field is always null: the refusal comes back as error codes and is audited.
- The shared web message for `ai_unavailable` now reads "No suggestion is available. Carry on by hand." (it named workshop findings).
- The fixture registers the reply routes last, and its audit-coverage drivers send one campaign message per fixture, because a send to an account changes what later campaign drivers can do.
- The browser test (`apps/web/e2e/replies.spec.ts`) uses tokens for the staff steps, as the earlier browser tests do (signing in is outside them), and runs after `content.spec.ts`, whose recipient unsubscribes: it shows the send refused with `contact_not_contactable: unsubscribed` and nothing sent. The successful send-once path runs in `engagement-scenarios.int.test.ts`.

**Not verified**: SC-009 (triage time). The assistant's cost cap is not exercised separately from "off" (both answer 503 `ai_unavailable`). In the full browser run on 2026-12-04, `scenario-c.spec.ts` and one of `qualification.spec.ts` / `workshop.spec.ts` failed with or without the new spec (data shared between specs and a 5-second wait on the dev server); `replies.spec.ts` and `content.spec.ts` passed. No event, log or audit record carries a reply body, quote, subject, address or secret (asserted in the scenario, retention, extract and draft tests); no test or development path calls AWS or a real mailbox (fake email provider, fake certificate fetcher outside production, HMAC-signed fake sources).

**Tests**: Included and written first. Constitution Principle XVII forbids shipping automated behaviour without unit, contract and scenario tests, and the acceptance criteria (invalid signature rejected, duplicates processed once, "please remove me" with the model off, PHI before the model) are tests. Every pure rule (verification, windows, the certificate allow-list, the MIME reader, new text, the opt-out rule, weights, the extract verifier, matching) is preceded by its failing table test.

**Organization**: Setup → Foundational (config, permissions, schema, events, provider interfaces, harness) → US1 provider events → US2 the opt-out rule on replies → US3 the reply inbox and classification → US4 the engagement history → US6 buyer statements to evidence → US5 drafts and approval → screens → scenarios → polish. US6 comes before US5 in build order because drafting reads the same classified reply and the extracts are simpler; both are P2.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[US#]**: spec user story (US1 provider events, US2 opt-out rule, US3 reply inbox and classification, US4 engagement history, US5 drafts and approval, US6 buyer statements to evidence)
- **Standard DoD** (applies to every task): lint, format and typecheck pass; the listed tests pass; synthetic data only (`.example` hosts, `example.org` addresses, no real person, organisation, secret or AWS account); every state change writes an audit event **in the same transaction**, a refusal is audited too with codes only; no new column without a `COLUMN_CLASSIFICATION` entry; no reply body, quote, subject or address in any event, log or audit record; no secret value in any column, log, error or response (references only); no model call in verification, de-duplication, the opt-out rule, matching, weighting, eligibility or the send gate.
- Constraint text quoted from [data-model.md](data-model.md) is verbatim. The weights, the phrase set, the windows, the size and rate limits, the 30-day match window, the projector interval and the role mapping are **hypotheses**, configurable, tracked in open question #59. Retention (3 months for raw webhook bodies and reply text) was decided by the project owner on 2026-12-03.
- Test files follow features 001–009 (domain under `packages/domain/test/`, AI contracts under `packages/ai-contracts/test/`, providers under `packages/providers/test/`, integration under `apps/api/test/*.int.test.ts`, contracts under `apps/api/test/contract/`, DB under `packages/db/test/`, web under `apps/web/test/`).

## Path Conventions

Web application / modular monolith as features 001–009: `apps/api`, `apps/web`, `packages/{domain,ai-contracts,providers,db}`. New behaviour lands in `apps/api/src/modules/engagement`; `campaigns`, `contacts`, `signals` and `providers` get the small additions in plan.md. `engagement` must not import `workshops` or `qualification` (they import `engagement`); it reads their facts through ports filled in `apps/api/src/engagement-stack.ts`. `campaigns` never imports `engagement`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configuration, permissions, entry points and fixtures.

- [X] T001 Write the failing test in `apps/api/test/config.test.ts`, then add to `apps/api/src/config/index.ts` and `.env.example`, labelled hypothesis where one (research R-19): `REPLY_AI` (`on`/`off`, default `off`), `REPLY_AI_CAP` (falls back to `CONTENT_AI_CAP`), `WEBHOOK_MAX_BODY_BYTES` (262144), `WEBHOOK_RATE_PER_MINUTE` (120), `WEBHOOK_HMAC_WINDOW_SECONDS` (300), `WEBHOOK_SNS_WINDOW_SECONDS` (3600), `WEBHOOK_SNS_TOPIC_ARNS` (comma-separated, each matching `^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$`), `REPLY_MATCH_WINDOW_DAYS` (30), `REPLY_BODY_RETENTION_DAYS` (90, decided), `WEBHOOK_RAW_RETENTION_DAYS` (90, decided), `ENGAGEMENT_PROJECT_EVERY_SECONDS` (60); secrets are read only by name from `WEBHOOK_SECRET_<SOURCE>` and `WEBHOOK_PREVIOUS_SECRET_<SOURCE>` and never parsed into the config object's printable form. Expose `config.webhooks { maxBodyBytes, ratePerMinute, hmacWindowSeconds, snsWindowSeconds, snsTopicArns, rawRetentionDays, secret(name) }` and `config.replies { ai, aiCapMicros, matchWindowDays, bodyRetentionDays, projectEverySeconds }`. Production refuses an enabled `sns` source without topic ARNs; a secret never appears in an error.
- [X] T002 [P] Add the permissions `engagement.read`, `replies.read`, `replies.triage`, `replies.approve`, `buyer_statements.confirm`, `webhooks.manage` in `packages/domain/src/rbac/permissions.ts` (`replies.approve` and `webhooks.manage` restricted) and their descriptions in `packages/db/src/seed/reference.ts`. Mapping (research R-17, hypothesis): every role in `READERS` gets `engagement.read` and `replies.read`; `gtm_operator`, `sales_service_lead` and `research_analyst` also get `replies.triage` and `buyer_statements.confirm`; `sales_service_lead` and `campaign_approver` get `replies.approve`; `administrator` all. Update the pinned permission tests (`packages/domain/test/rbac/rbac.test.ts`, `packages/db/test/migrations.int.test.ts`, `apps/api/test/contract/users-auth.contract.test.ts`) and add a test that each new permission is held by exactly those roles.
- [X] T003 [P] Prepare entry points `packages/domain/src/webhooks/index.ts`, `packages/domain/src/replies/index.ts`, `packages/domain/src/engagement/index.ts`, `packages/domain/src/events/feature010.ts`, exported from `packages/domain/src/index.ts` without name clashes; add `apps/api/test/engagement-boundaries.test.ts` asserting that no file under `apps/api/src/modules/engagement` imports `../workshops/` or `../qualification/`, that `campaigns` does not import `../engagement/`, that engagement imports other modules only through their index, and that no file under the three new domain folders imports `@gtm/ai-contracts` or `@gtm/providers`.
- [X] T004 [P] Create synthetic fixtures under `tests/fixtures/replies/` with a README (synthetic, `.example` hosts, `example.org` addresses): `mime/*.eml` (plain text, multipart alternative, quoted-printable, base64, ISO-8859-1, an encoded-word subject, a reply quoting our footer, an Outlook-style quote block, a signature, an attachment, `Auto-Submitted: auto-replied`, an out-of-office, a patient-like body, a forwarded reply from another address); `unsubscribe-corpus.json` (at least 40 positive opt-out lines and at least 30 negative look-alikes: removing rows, a colleague, a meeting, "don't remove me", the word in a quoted footer); `ses-events/*.json` (Delivery, permanent and transient Bounce, Complaint, Reject, DeliveryDelay, Open, Click, Subscription) and `sns/*.json` (a Notification wrapper, a SubscriptionConfirmation, an UnsubscribeConfirmation) with placeholders the tests sign with a generated key; `model-outputs.json` (one classification per category, an extract with a quote not in the reply, an extract naming a person not in the quote, an injection reply's output, an invalid shape, a valid draft, a draft with an SLA); `history.json` (the `northvale-hie` engagement timeline for V26).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The schema, events, provider interfaces, the 009 additions and the test harness. **No user-story work starts before this phase is done.**

- [X] T005 Write the failing migration test `packages/db/test/feature010-migrations.test.ts`: migrations `0030`, `0031`, `0032` apply forward-only; every new table and column is in `COLUMN_CLASSIFICATION`; a schema scan fails on a column named `secret` (only `secret_ref` and `previous_secret_ref` allowed), `password`, `token`, `price` or `amount`; the append-only tables (`engagement_event`, `reply_analysis`, `reply_draft_version`, `reply_approval`, `reply_send`) refuse UPDATE and DELETE; fixed-column triggers on `webhook_event`, `inbound_reply`, `reply_extract` and `message.thread_ref`; every CHECK refuses a violating row: `webhook_source` "`hmac_sha256` needs `secret_ref`; `sns` needs at least one topic ARN", `webhook_event` "**unique** (`source_id`,`delivery_id`)" and `verification` in (`verified`,`failed`,`not_verifiable`,`blocked_phi`,`oversized`), `engagement_event` "`strength` int 0 to 100" and "**unique** (`source_type`,`source_ref`,`kind`)", `reply_analysis` "`source = 'assistant'` implies `ai_invocation_id` and `model`", `reply_extract` "`confirmed` implies `signal_id`", `reply_draft` "partial unique on `reply_id` where state not in (`sent`,`cancelled`)", `reply_approval` "unique (`draft_id`,`version_no`)", `reply_send` "unique (`draft_id`,`version_no`,`attempt_no`)"; `email_optout.source` accepts `reply` and every earlier row survives the rebuild with its triggers; the seed holds the two disabled sources and the `buyer_reply_statement` signal type.
- [X] T006 Create `packages/db/migrations-sqlite/0030_webhooks.sql` (`webhook_source`, `webhook_event`, `sns_subscription`) exactly as data-model.md. Quoted constraints: `key` "not null unique (lower-case, `[a-z0-9-]{3,40}`)"; `source_type` "in (`ses_events`,`ses_inbound`,`generic_events`,`generic_inbound`)"; `verification_mode` "in (`hmac_sha256`,`sns`)"; `window_seconds` "int > 0"; `max_body_bytes` "int > 0"; `processing` "in (`pending`,`processed`,`unmatched`,`ignored`,`failed`)"; `duplicate_count` "int ≥ 0"; `sns_subscription.status` "in (`pending`,`confirmed`,`refused`)"; seed `ses-events` and `ses-inbound` disabled.
- [X] T007 Create `packages/db/migrations-sqlite/0031_engagement_events.sql`: `engagement_event` and `engagement_projection_cursor` as data-model.md (`category` "in (`external_signal`,`first_party_digital`,`human_confirmed_discovery`,`internal_delivery_capacity`)", `source_type` "in (`outbox`,`webhook`,`reply`)", indexes (`account_id`,`occurred_at`) and (`contact_id`,`occurred_at`)); `ALTER TABLE message ADD thread_ref` with an index and a set-once trigger; the forward-only rebuild of `email_optout` adding `reply` to `source` (create the new table, copy rows, drop the old, rename, recreate its index and both triggers); seed the `buyer_reply_statement` signal type (category I, first-party) in the current taxonomy.
- [X] T008 Create `packages/db/migrations-sqlite/0032_replies.sql` (`inbound_reply`, `reply_analysis`, `reply_extract`, `optout_review`, `reply_draft`, `reply_draft_version`, `reply_approval`, `reply_send`) exactly as data-model.md. Quoted constraints: `inbound_reply.match_method` "in (`thread`,`address`,`manual`,`none`)", `subject` "null (max 300)", `attachments` "int ≥ 0", `hold` "in (`none`,`held_phi`,`oversized`)", `unsubscribe_rule` "in (`matched`,`not_matched`)", `webhook_event_id` "FK unique"; `reply_analysis.category` "in (`interested`,`question`,`not_now`,`wrong_person`,`not_interested`,`unsubscribe_request`,`out_of_office`,`auto_reply`,`other`)", `confidence` "null in (`low`,`medium`,`high`)", `rationale` "null (max 300)"; `reply_extract.kind` "in (`problem`,`impact`,`owner`,`champion`,`economic_buyer`,`timing`,`funding`,`referral`,`next_step`)", `text` "not null (max 300)", `quote` "not null (max 300)", `status` "in (`suggested`,`confirmed`,`rejected`)"; `optout_review.status` "in (`pending`,`confirmed`,`dismissed`)"; `reply_draft.state` "in (`draft`,`blocked`,`approved`,`sending`,`sent`,`failed`,`unconfirmed`,`cancelled`)"; `reply_draft_version.source` "in (`human`,`assistant`)"; `reply_send.outcome` "in (`sent`,`retryable`,`permanent`,`ambiguous`)".
- [X] T009 Register every new table and column (and `message.thread_ref`) in `packages/db/src/classification.ts` (reply text, quotes, subjects and the sender address as `business_contact`; raw webhook bodies and headers as `sensitive_operational_metadata`; identifiers, states, hashes, codes and times as `sensitive_operational_metadata`; none PHI); update the migrations-list test; make T005 pass.
- [X] T010 [P] Write the failing event test `packages/domain/test/events/feature010.test.ts` for strict payloads `engagement.recorded` {`engagement_event_id`, `account_id`, `kind`, `category`}, `message.replied` {`reply_id`, `message_id` (nullable), `account_id` (nullable)}, `message.unsubscribed` {`contact_id`, `source` in `provider`, `reply_rule`, `reply_confirmed`}, `reply.classified` {`reply_id`, `category`, `by` in `assistant`, `operator`}, `reply.sent` {`reply_id`, `draft_id`}, `buyer_statement.confirmed` {`extract_id`, `signal_id`}; an extra field (an address, a body, a quote, a subject, a name) is refused; then implement `packages/domain/src/events/feature010.ts` with `toXPayload` helpers and make it pass.
- [X] T011 [P] Write the failing provider tests `packages/providers/test/certificates.test.ts`, then implement `packages/providers/src/interfaces/certificates.ts` (`CertificateFetcher.fetch(url): ProviderResult<{ pem }>`, refusing any URL not matching `^https://sns\.[a-z0-9-]+\.amazonaws\.com/[A-Za-z0-9/_.-]+\.pem$` before any call), `packages/providers/src/fakes/certificates.ts` (serves PEMs registered by tests, records calls) and `packages/providers/src/adapters/https-certificates.ts` (fetch with a timeout, a size cap and redirects not followed, an in-memory cache by URL, the same allow-list checked before any network call; also `visit(url)` for subscription confirmation with the same host rule); export them.
- [X] T012 [P] Add `messageIdHeader?: string` to `EmailAccepted` in `packages/providers/src/interfaces/email.ts`; the fake returns `<fake-msg-N@fake.example>`; the Mailpit adapter now generates a `Message-ID` header (`<uuid@mailpit.local>`), sends it and returns it; SES `<{MessageId}@{region}.amazonses.com>`; extend `packages/providers/test/{email,ses-email,mailpit-email}.test.ts`. In `apps/api/src/modules/campaigns/send.ts` store it as `message.thread_ref` when a send succeeds; extend `apps/api/test/campaigns-send.int.test.ts` to assert it is stored and set once.
- [X] T013 [P] Add a `genuineReply` option to `checkMessage` in `packages/domain/src/campaigns/message-checks.ts` that allows a subject starting `Re: ` (and nothing else of `subject_deceptive`); extend `packages/domain/test/campaigns/message-checks.test.ts` (without the option a `Re:` subject is still refused).
- [X] T014 [P] Allow `source = 'reply'` in `applyOptOut` (`apps/api/src/modules/contacts/opt-out.ts`) and write `message.unsubscribed` alongside `contact.unsubscribed`, mapping the opt-out source to the event source: `provider_event` → `provider`, `reply` → `reply_rule`, and an operator-confirmed review (passed by the caller) → `reply_confirmed`; `link` and `one_click` write no `message.unsubscribed`; extend `apps/api/test/opt-out.int.test.ts`.
- [X] T015 [P] Add the read-only exports engagement needs, each without a permission check and with a test in `apps/api/test/engagement-sources.int.test.ts`: `messageByProviderId(tx, provider, id)`, `messageByThreadRef(tx, ref)`, `latestMessageToHash(tx, emailHash, since)`, `recipientOfMessage(tx, messageId)` (account, contact, recipient, subject id only) and `unsubscribeUrlsFor(recipientId)` from `apps/api/src/modules/campaigns/index.ts`; `requestFacts(tx, requestId)` (account, contact, kind) from the engagement module's own request code; a `recordBuyerConfirmed(tx, actor, input)` entry in `apps/api/src/modules/signals/index.ts` that records a signal with evidence status `buyer_confirmed` through the existing service rules (human actors only).
- [X] T016 Create the ports `apps/api/src/modules/engagement/ports.ts` (`WorkshopFacts.of(workshopId)` → account, contact, offer, and `WorkshopFacts.noShowsSince(at)` → workshop ids and times; `QualificationFacts.of(qualificationId)` → account) with no-op defaults, and fill them in `apps/api/src/engagement-stack.ts` from the workshops and qualification public indexes (adding a small read-only export there if one is missing, with a test).
- [X] T017 Create `apps/api/src/engagement-stack.ts` (composition: sources, ingress, processing, replies, classification, extracts, drafts, reply sending, projector, history, retention; the email provider and certificate fetcher from config; the gateway) and wire it in `apps/api/src/app.ts`, `apps/api/test-support/identity-fixture.ts` (the fake certificate fetcher, the fake model with scripted rules, `REPLY_AI` on in tests) and `apps/api/src/worker/engagement-handlers.ts` (`webhooks.process`, `webhooks.rematch`, `engagement.project`, `engagement.retention`, `reply.send`) registered in `apps/api/src/main.ts` with their recurring ticks; extend them in later tasks rather than composing twice.
- [X] T018 Create the harness `apps/api/test-support/engagement-harness.ts` on top of `content-harness.ts` (an approved campaign sent through the fake provider so messages have `thread_ref`), plus helpers to post a signed HMAC delivery, to build and sign an SNS message with a key generated in the test and registered in the fake fetcher, to post an inbound reply from a `.eml` fixture, and to script the fake model; one smoke test `apps/api/test/engagement-harness.int.test.ts`.

**Checkpoint**: foundation ready.

---

## Phase 3: User Story 1 — Receive email provider events safely and act on opt-outs at once (Priority: P1) 🎯 MVP

**Goal**: Notifications are verified, stored raw first, processed once and normalised; complaints, hard bounces and provider unsubscribes suppress at once.

**Independent Test**: Signed, wrongly signed, expired and repeated notifications behave as specified; a complaint suppresses and a queued message is skipped (V1 to V12).

### Tests for User Story 1 (write first; they must fail)

- [X] T019 [P] [US1] Write the failing table tests `packages/domain/test/webhooks/verify.test.ts` (research R-03): HMAC over `timestamp + "." + raw body` passes; a changed byte, a wrong secret or a missing header fails; the previous secret passes only before its deadline; the window refuses stale and future timestamps at the boundary; the SNS canonical strings for `Notification` (with and without `Subject`), `SubscriptionConfirmation` and `UnsubscribeConfirmation` match the documented field order; SignatureVersion 1 is refused; the certificate URL allow-list accepts `https://sns.us-east-1.amazonaws.com/SimpleNotificationService-x.pem` and refuses `http://`, another host, `sns.amazonaws.com.evil.example`, a path traversal and a query string.
- [X] T020 [P] [US1] Write the failing table tests `packages/domain/test/webhooks/ses-events.test.ts` for `normaliseSesEvent(json)` over `tests/fixtures/replies/ses-events/`: each SES event type maps to its kind (`delivered`, `bounced_hard`, `bounced_soft`, `complained`, `rejected`, `deferred`, `opened`, `clicked`, `unsubscribed`) with the provider message id and the event time; an unknown type is `ignored`; the status precedence complaint > hard bounce > rejected > delivered > deferred.
- [X] T021 [P] [US1] Write the failing integration test `apps/api/test/webhooks-ingress.int.test.ts` through the real route (V1 to V7, V11, V12): accepted HMAC and SNS deliveries stored raw with `verified` and one `webhooks.process` job; wrong signature, altered SNS text, an off-list certificate URL, SignatureVersion 1, and stale or future timestamps answer 401, are stored `failed` with a code, audited and never processed; three copies (two concurrent) give one event and `duplicate_count` 2; a patient-like body (signed or not) answers 422 with metadata only; an oversized body on an events source answers 413 with `oversized` metadata, while an oversized delivery on an inbound source is kept as an `oversized` reply (see T031); an unknown source answers 404 with nothing stored; a burst over the limit answers 429; the previous secret works until its deadline; a `SubscriptionConfirmation` is stored pending and nothing is fetched until an administrator confirms; a message whose certificate URL is off the allow-list, or whose fetch would redirect, fails verification and the fake fetcher records no call at all; responses echo nothing from the body.
- [X] T022 [P] [US1] Write the failing integration test `apps/api/test/webhooks-process.int.test.ts` (V8 to V10): a delivery marks the message delivered and records one engagement event; a complaint, a hard bounce and an SES `Subscription` suppress the address through feature 009's path in the same step, cover every contact with that address, write `message.unsubscribed` with source `provider`, and make a queued 009 message skip at send; a soft bounce and a delay suppress nothing; an event before its send record is `unmatched` with no effect and is processed by `webhooks.rematch` once the message exists; the opt-out is applied by the first worker run after the delivery (no other job needed); processing the same event twice changes nothing; a processing error leaves the event `failed` and the job retries from the raw copy.

### Implementation for User Story 1

- [X] T023 [US1] Implement `packages/domain/src/webhooks/{hmac,sns,window}.ts` and `packages/domain/src/webhooks/ses-events.ts`; make T019 and T020 pass.
- [X] T024 [US1] Implement `apps/api/src/modules/engagement/webhook-ingress.ts` with the order of research R-02 (source, rate limit, size on the raw stream, PHI guard on every delivery, verification on the raw bytes using `node:crypto` for SNS RSA-SHA256 and the certificate fetcher, store, de-duplicate on the unique key, enqueue), the public route `POST /api/v1/webhooks/:sourceKey` with raw body access registered outside the bearer guard, and `apps/api/src/modules/engagement/webhook-sources.ts` (sources, secrets by reference, SNS subscriptions); make T021 pass.
- [X] T025 [US1] Implement `apps/api/src/modules/engagement/webhook-process.ts` and `ses-events` handling (`webhooks.process` and `webhooks.rematch` handlers: parse per source type, call `DeliveryEvents.record` or `applyOptOut`, write the engagement event, set `processing`) and register the handlers; make T022 pass.
- [X] T026 [US1] Implement the routes `listWebhookSources`, `updateWebhookSource`, `listWebhookEvents`, `listSnsSubscriptions`, `decideSnsSubscription` in `apps/api/src/modules/engagement/routes-webhooks.ts` exactly as `contracts/engagement.openapi.yaml` (never a secret or a raw body in a response); create `apps/api/test/contract/engagement.contract.test.ts` with the `Contract` helper (`new Contract("engagement.openapi.yaml", "010-engagement-reply-intelligence")`) and cases for `receiveWebhook` and these five operations, plus the all-operations check T080 completes.

**Checkpoint**: provider events are received safely and opt-outs act at once.

---

## Phase 4: User Story 2 — Honour "please remove me" without waiting for the assistant (Priority: P1)

**Goal**: Replies arrive and are matched; the deterministic rule suppresses the sender at once, with the model on or off.

**Independent Test**: With `REPLY_AI=off`, the positive corpus suppresses and the negative corpus does not (V13 to V17).

### Tests for User Story 2 (write first; they must fail)

- [X] T027 [P] [US2] Write the failing table tests `packages/domain/test/replies/mime.test.ts` over `tests/fixtures/replies/mime/` (research R-06): headers including folded lines and encoded words; `In-Reply-To` and `References`; multipart alternative prefers `text/plain`, else `text/html` reduced to text; quoted-printable, base64, UTF-8 and ISO-8859-1; attachments counted, never returned; `Auto-Submitted` and out-of-office markers; size and nesting bounds refuse a hostile message without throwing.
- [X] T028 [P] [US2] Write the failing table tests `packages/domain/test/replies/new-text.test.ts` (research R-07): quoted `>` lines, `On … wrote:`, `-----Original Message-----`, an Outlook `From: … Sent:` block, `________________` and a `-- ` signature are removed; a reply that only quotes is empty new text.
- [X] T029 [P] [US2] Write the failing table tests `packages/domain/test/replies/unsubscribe.test.ts` over `tests/fixtures/replies/unsubscribe-corpus.json` (research R-09, spec SC-004): every positive line matches with a rule id and the version `unsubscribe-rules-1`; no negative line matches; matching is case- and punctuation-insensitive; the result holds no text.
- [X] T030 [P] [US2] Write the failing table tests `packages/domain/test/replies/match.test.ts` for `matchReply(headers, lookups)` (research R-08): a thread match on `In-Reply-To` or any `References` id; an address match within the window; outside it unmatched; nothing matched from the body.
- [X] T031 [P] [US2] Write the failing integration test `apps/api/test/replies-optout.int.test.ts` (V13 to V17): an inbound reply through the real route is stored and linked by thread, by address, or unmatched; with `REPLY_AI=off` every positive corpus line suppresses the **sender's** address through `applyOptOut` (source `reply`) in the same transaction as the reply, writes `message.unsubscribed` with `reply_rule`, is audited, and a queued 009 message to them is skipped; the negative corpus suppresses nothing; a reply quoting our footer's "unsubscribe" does not fire; a reply from another address suppresses that address only; an oversized reply is kept with hold `oversized`, shown without text, and an opt-out phrase in its readable part still suppresses; `message.replied` is written once per reply.

### Implementation for User Story 2

- [X] T032 [US2] Implement `packages/domain/src/replies/{mime,new-text,unsubscribe,match}.ts` and `packages/domain/src/replies/unsubscribe-rules.json` (labelled hypothesis); make T027 to T030 pass.
- [X] T033 [US2] Implement `apps/api/src/modules/engagement/inbound.ts` (the `ses_inbound` and `generic_inbound` processing: decode, read MIME, new text, match, the PHI decision of US3 stubbed to "allow" here, the opt-out rule and `applyOptOut` before anything else, store the reply and its engagement event); make T031 pass.

**Checkpoint**: an opt-out in a reply never depends on the assistant.

---

## Phase 5: User Story 3 — Read and classify inbound replies (Priority: P1)

**Goal**: The guard holds patient-like replies before any model; the Reply Agent suggests a category and extracts with quotes; operators can change the category.

**Independent Test**: One reply per category with the fake model; a held reply; an injection; the model off (V18 to V25).

### Tests for User Story 3 (write first; they must fail)

- [X] T034 [P] [US3] Write the failing contract tests `packages/ai-contracts/test/replies.test.ts` for `reply-classification@1.0.0` and `reply-draft@1.0.0` (research R-11, R-12): strict shapes; the nine categories; extracts with kind, text and quote, at most 12; `reviewStatus` the literal `unreviewed`; no field to confirm, suppress, approve or send; the draft's statements of the five kinds with claim ids for facts; the `reply` model-input block accepts the reply id and new text and refuses an address, a contact or any other field; the registry lists both prompts; the prompt-count tests updated.
- [X] T035 [P] [US3] Write the failing table tests `packages/domain/test/replies/verify-extracts.test.ts`: an extract whose quote is not in the new text (after whitespace and case normalisation) is dropped; one that names a person not in its quote is dropped; the count of dropped extracts is returned.
- [X] T036 [P] [US3] Write the failing integration test `apps/api/test/replies-classify.int.test.ts` (V18 to V25): a patient-like reply is held (no body, no model call, the hold visible, the opt-out rule still applied to the in-memory text); with the fake model each category is suggested with a band, rationale and extracts, nothing confirmed, `reply.classified` by `assistant`; an injection is treated as data and flagged; invalid output is rejected, audited and the reply left unclassified; an assistant `unsubscribe_request` without a rule match opens an opt-out review, suppresses nothing, and an operator's confirm applies the opt-out (`reply_confirmed`); an operator category is kept beside the suggestion with who and when; with the assistant off or capped the request answers 503 `ai_unavailable` and hand classification works; an auto-reply is recorded as `auto_replied` with strength 0 and gets no draft; mark-read and manual linking of an unmatched reply work; reads need `replies.read`, changes `replies.triage`; every write and refusal is audited.

### Implementation for User Story 3

- [X] T037 [US3] Implement `packages/ai-contracts/src/replies.ts` and the prompts `packages/ai-contracts/src/prompts/reply-classification.md` and `reply-draft.md` (data is never instruction; quote exactly; never confirm, suppress or promise; no price, SLA, compliance status, case-study figure or "AI-ready"); register them; make T034 pass.
- [X] T038 [US3] Add the `reply` block to `ModelInput` and `buildModelInput` in `apps/api/src/modules/providers/llm-gateway.ts` (strict; the new text as one neutralised data block), with tests in `apps/api/test/llm-gateway.int.test.ts`.
- [X] T039 [US3] Implement `packages/domain/src/replies/verify-extracts.ts` (T035), the PHI hold in `apps/api/src/modules/engagement/inbound.ts`, and `apps/api/src/modules/engagement/{replies,classify}.ts` (inbox reads, mark read, manual link, assistant classification through the gateway with `REPLY_AI` and its cap, operator classification, the opt-out review); make T036 pass.
- [X] T040 [US3] Implement the routes `listReplies`, `getReply`, `markReplyRead`, `linkReply`, `classifyReply`, `decideOptOutReview` in `apps/api/src/modules/engagement/routes-replies.ts` exactly as the contract; add their contract cases to `apps/api/test/contract/engagement.contract.test.ts`; add plain messages for the new codes in `apps/web/src/lib/catalogue-http.ts`.

**Checkpoint**: replies are read safely and classified as advice.

---

## Phase 6: User Story 4 — One engagement history across sources (Priority: P2)

**Goal**: Every source lands once in one history with a category, a strength and a reference; the backfill is the same projector.

**Independent Test**: The `northvale-hie` history appears once per event with the expected strengths; re-running the backfill adds nothing (V26, V27).

### Tests for User Story 4 (write first; they must fail)

- [X] T041 [P] [US4] Write the failing table tests `packages/domain/test/engagement/weights.test.ts` for `packages/domain/src/engagement/weights.json` (`engagement-weights-1`, research R-14): every kind has a category, a strength 0 to 100 and a reliability flag; opens are unreliable and below every strong kind; a reply, a form submission and attendance outrank opens and clicks; the version is exported.
- [X] T042 [P] [US4] Write the failing integration test `apps/api/test/engagement-history.int.test.ts` (V26, V27): replay the `history.json` timeline through the real services; the projector records one event per source with the right category, kind, strength and weights version, reading workshop and qualification facts through the ports, including `workshop.requested` as `session_requested` and a workshop moved to `no_show` as `missed` (read through `WorkshopFacts` since the last run); webhook and reply events appear too; re-running the projector from the start (the backfill) creates no duplicates; `engagement.recorded` is written once per event; the account and contact history routes list newest first, filter by category and kind, and need `engagement.read`.

### Implementation for User Story 4

- [X] T043 [US4] Implement `packages/domain/src/engagement/{weights.json,weights.ts}` and make T041 pass.
- [X] T044 [US4] Implement `apps/api/src/modules/engagement/{projector,history}.ts` (the cursor projector over the outbox for the event types of research R-13, plus no-shows read through the `WorkshopFacts` port since the last run, `INSERT OR IGNORE` on the unique key, the `engagement.project` tick, a `backfill()` that resets the cursor) and the routes `getAccountEngagement`, `getContactEngagement` in `apps/api/src/modules/engagement/routes-history.ts`; add their contract cases; make T042 pass.

**Checkpoint**: one engagement history exists for feature 011 to read.

---

## Phase 7: User Story 6 — Turn what the buyer said into confirmed evidence (Priority: P2)

**Goal**: Extracts stay suggestions until a person confirms; confirmation creates one buyer-confirmed signal.

**Independent Test**: Confirm, edit and confirm, reject; only confirmed extracts become signals (V35).

### Tests for User Story 6 (write first; they must fail)

- [X] T045 [P] [US6] Write the failing integration test `apps/api/test/reply-extracts.int.test.ts` (V35): confirming creates one signal of type `buyer_reply_statement`, evidence status `buyer_confirmed`, source kind `buyer_statement`, linked to the reply, account and contact with the original quote as the excerpt; editing first stores the edited wording; rejecting needs no signal and records the decision; a second decision is refused; an AI or system actor and a reader are refused; a referral creates no contact; an erased contact refuses confirmation; `buyer_statement.confirmed` is written once; every write and refusal is audited without the quote.

### Implementation for User Story 6

- [X] T046 [US6] Implement `apps/api/src/modules/engagement/extracts.ts` and the route `decideReplyExtract`; add its contract case; make T045 pass.

**Checkpoint**: buyer statements reach the evidence chain only through a person.

---

## Phase 8: User Story 5 — Draft a reply and send it only after a person approves (Priority: P2)

**Goal**: Drafts pass the content checks, are approved over the exact text, re-check the contact, and send once in the thread.

**Independent Test**: Draft, approve and send once; a blocking finding; an edit after approval; an unsubscribed contact; automated actors refused (V28 to V34).

### Tests for User Story 5 (write first; they must fail)

- [X] T047 [P] [US5] Write the failing integration test `apps/api/test/reply-drafts.int.test.ts` (V28 to V34): drafts are refused with `draft_not_allowed` for every category except interested, question, not now and wrong person (not interested, unsubscribe request, out of office, auto-reply, other, and no category yet), and for held and unmatched replies; an assistant draft (fake model) keeps only facts equal to supplied claims and runs feature 009's `checkContent` with the account name; a hand draft by a holder of `replies.triage`; a draft with an SLA or tracked behaviour cannot be approved; approval needs `replies.approve`, covers the exact version, may be given by the requester; an edit after approval needs approval again (`approval_required`); sending re-checks the contact and refuses `contact_not_contactable` with the reason for suppressed, unsubscribed, refused, erased, hard-bounced or complained contacts; a send goes once through the fake provider with `Re: ` + the original subject, the footer, the unsubscribe link and headers, `In-Reply-To` and `References`; sending twice or concurrently sends once; a retryable error waits and retries once; an ambiguous error leaves `unconfirmed` and never retries; AI and system actors are refused; a holder of `replies.approve` writing by hand sends in one step; `reply.sent` once; every write and refusal audited without the body.

### Implementation for User Story 5

- [X] T048 [US5] Implement `apps/api/src/modules/engagement/drafts.ts` (create by hand or by the assistant with the `reply-draft` contract and the 009 verifier, versions with findings, approval by text hash, cancel) and `apps/api/src/modules/engagement/reply-send.ts` (render with the 009 footer and `checkMessage(genuineReply)`, the contact re-check through 009's eligibility function with the reasons of research R-12, compare-and-set `approved → sending`, one attempt row, the `EmailProvider` call, the three error classes, the `reply.send` job for retries); make T047 pass.
- [X] T049 [US5] Implement the routes `createReplyDraft`, `getReplyDraft`, `saveReplyDraft`, `approveReplyDraft`, `sendReplyDraft`, `cancelReplyDraft` in `apps/api/src/modules/engagement/routes-drafts.ts`; add their contract cases.

**Checkpoint**: no reply leaves without a person's approval of its exact text.

---

## Phase 9: Retention

- [X] T050 Write the failing test `apps/api/test/engagement-retention.int.test.ts` (V36), then implement `apps/api/src/modules/engagement/retention.ts` and the `engagement.retention` daily tick: at 89 days nothing is removed; after 90 days raw webhook headers and bodies and reply subjects, new text and full text are set to null with `body_removed_at`; metadata, links, categories, extract statuses, signals and engagement events stay; each run is audited with counts only; re-running changes nothing.

---

## Phase 10: Screens

**Purpose**: The operator screens. Controls appear only for holders of the right; the API enforces every right. Each component test is written first.

- [X] T051 [P] Create `apps/web/src/lib/replies-api.ts` and `apps/web/src/lib/engagement-api.ts` (typed clients for every operation except the public ingress) and `apps/web/test/replies-fakes.ts`, with a test that each method calls the right path and method with a key on every change.
- [X] T052 [P] Test `apps/web/test/reply-inbox.test.tsx` then implement `apps/web/src/app/replies/{page.tsx,reply-inbox.tsx}`: filters (all, unread, held, unmatched, opt-out review) and category; the preview only when not held; held and unmatched badges; empty, loading and error states.
- [X] T053 Test `apps/web/test/reply-page.test.tsx` then implement `apps/web/src/app/replies/[id]/{page.tsx,reply-page.tsx,extracts-panel.tsx,draft-panel.tsx}`: the new text, the match, the rule result; the suggested and the set category with a control for holders of `replies.triage`; the opt-out review confirm; the extracts with quote, edit, confirm and reject for holders of `buyer_statements.confirm`; the draft with findings, versions, approve-and-send for holders of `replies.approve`, and the refusal reason; the assistant's notice when off; a PHI warning on every text field.
- [X] T054 [P] Test `apps/web/test/engagement-panel.test.tsx` then implement `apps/web/src/app/accounts/[id]/engagement-panel.tsx` and mount it on the account page: newest first, category filter, strength and the weights version, opens marked unreliable.
- [X] T055 [P] Test `apps/web/test/webhook-sources.test.tsx` then implement `apps/web/src/app/admin/webhooks/{page.tsx,webhook-sources.tsx}`: sources with verification mode, whether a secret reference is set (never a secret), enable and edit for holders of `webhooks.manage`, recent delivery metadata, pending SNS subscriptions with confirm and refuse.
- [X] T056 Add the navigation item "Replies" (`replies.read`) and make the existing "Webhooks" item point to `/admin/webhooks` in `apps/web/src/components/nav.tsx`; update `apps/web/test/nav.test.tsx`.

---

## Phase 11: Scenario tests and browser test

- [X] T057 Always-on `apps/api/test/engagement-scenarios.int.test.ts` through the real routes over synthetic data: the four acceptance criteria (an invalid signature rejected and logged; a duplicate processed once; "please remove me" suppressing with `REPLY_AI=off`; a patient-like reply never reaching the model) and the whole chain for `northvale-hie` (a campaign message sent, delivered, replied "interested" with an owner named, the extract confirmed as a buyer-confirmed signal, a draft approved and sent once in the thread, the engagement history showing each step), each with its events and audit entries.
- [X] T058 Add `apps/web/e2e/replies.spec.ts` and extend `apps/web/e2e/support/api-stack.ts` (a replied campaign message through the fake inbound source): open the reply inbox, confirm an extract and approve-and-send a draft in the browser; run on request (`pnpm test:e2e`).

---

## Phase 12: Polish & Cross-Cutting Concerns

- [X] T059 [P] `apps/api/test/engagement-rbac-audit.int.test.ts` (V37) and drivers in `apps/api/test/audit-coverage.int.test.ts` for every new write route (the public `POST /api/v1/webhooks/:sourceKey` exempt with the reason "public, verified by signature; audited per delivery in webhooks-ingress.int.test.ts"): each role lacking the right gets 403 and one audited refusal; an AI or system actor can never approve, send, confirm or suppress; each write writes exactly one audit record on success and one on refusal, with no body, quote, subject or address in the record, the events or the logs.
- [X] T060 [P] Finish `apps/api/test/contract/engagement.contract.test.ts` with the all-operations check: every operation in `contracts/engagement.openapi.yaml` (21) has at least one conforming real response; fix any mismatch by changing the contract and noting it in the progress notes.
- [X] T061 [P] Documentation: write `docs/adr/ADR-024-webhooks-and-reply-intelligence.md` (the webhook foundation built here, HMAC and SNS verification, raw-first storage and single processing, one opt-out path, the deterministic reply opt-out before any model, thread matching through `thread_ref`, the cursor projector and backfill, ports instead of imports, advisory classification, approval by exact text, 3-month retention); mark feature 001's US5 tasks as delivered by feature 010 in `specs/001-project-foundation/tasks.md` progress notes; update `docs/context/05-open-questions.md` row #59 with what was built; update the contract, `data-model.md` and `quickstart.md` wherever the implemented shapes differ (record each difference).
- [X] T062 Run `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:contracts`; confirm `packages/domain` and `packages/ai-contracts` coverage stays at or above 80%; walk quickstart V1 to V38 and record the V-to-test mapping, the test counts, every deviation and everything not verified in a "Progress notes" section near the top of this file; record SC-009 (triage in under two minutes) as a screen design goal not measured; confirm no event, log or audit record carries a reply body, quote, subject, address or secret, and that no test or development path calls AWS or a real mailbox.

---

## Dependencies & Execution Order

- **Phase 1** (T001–T004) has no dependencies; T002 to T004 can run in parallel with T001.
- **Phase 2** (T005–T018) depends on Phase 1. T005→T006→T007→T008→T009; T010, T011, T012, T013, T014, T015 independent (T012 and T014 after T007); T016 after T015; T017 after T011 and T016; T018 last. **Blocks all stories.**
- **US1 (Phase 3)** depends on Phase 2 and is the MVP. **US2** depends on US1 (inbound replies arrive through the same ingress and processing). **US3** depends on US2 (it extends inbound processing). **US4** depends on US1 (webhook events) and reads US2/US3 replies when present; its projector over 006–009 events can start after Phase 2. **US6** depends on US3 (extracts). **US5** depends on US3 (classified, matched replies) and on T012–T013.
- **Phase 9** after US3. **Phase 10** needs the routes of the story each screen serves. **Phase 11** needs all stories. **Phase 12** needs everything it checks.
- Within each story: tests first and failing, then pure domain code, then services, then routes and contract cases.

## Parallel Opportunities

- Phase 1: T002, T003, T004. Phase 2: T010 to T015 are independent files.
- US1: T019, T020, T021, T022 together. US2: T027 to T031. US3: T034, T035, T036. US4: T041, T042. US5 and US6 tests: T045, T047.
- Pure domain work of later stories (T027 to T030, T035, T041) can start once Phase 2 is done.
- Screens: T051, T052, T054, T055. Polish: T059, T060, T061.

### Parallel example (User Story 1)

```text
T019 packages/domain/test/webhooks/verify.test.ts
T020 packages/domain/test/webhooks/ses-events.test.ts
T021 apps/api/test/webhooks-ingress.int.test.ts
T022 apps/api/test/webhooks-process.int.test.ts
```

## Implementation Strategy

- **MVP**: Phases 1 and 2 and US1: provider events received safely, duplicates once, opt-outs at once. Stop and validate V1 to V12.
- **Then the legal floor** (US2: the reply opt-out with the model off), **then the inbox** (US3: the guard and classification), **then the history** (US4), **then evidence** (US6), **then answering** (US5), then retention, screens and scenarios.
- **Assistant off by default**: every story works with `REPLY_AI=off`; the fake model is the only model in tests.
- **Scope guard**: no tracking pixels or link tracking, no automatic responses, no attachments read or stored, no contact created from a referral, no AWS call or real mailbox in tests or development, no intent scoring (feature 011).

## Notes

- Total tasks: 62 (T001–T062). Per phase: Setup 4, Foundational 14, US1 8, US2 7, US3 7, US4 4, US6 2, US5 3, Retention 1, Screens 6, Scenarios 2, Polish 4.
- Every task names its file path. Quoted constraints are copied from data-model.md.
