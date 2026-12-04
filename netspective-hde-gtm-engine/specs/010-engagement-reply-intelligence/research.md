# Research: Engagement and Reply Intelligence

Decisions for feature 010, resolving every unknown in the plan's Technical Context. Each item: **Decision**, **Rationale**, **Alternatives**. Values marked *hypothesis* are configurable and tracked in open question #59.

## R-01 Where the behaviour lives, and how it avoids an import cycle

**Decision**: the new behaviour lands in the existing `engagement` module (feature 006 owns it for public forms and consent). `engagement` reads `campaigns`, `content`, `contacts`, `accounts`, `offers`, `signals` and `providers` through their public indexes. `workshops` and `qualification` already import `engagement`, so `engagement` must not import them: the two facts it needs from them (the account and contact of a workshop; the account of a confirmed qualification fact) come through **ports** filled at composition time, the pattern the routing stack already uses (`LatePorts`). `campaigns` never imports `engagement`.

**Rationale**: the runbook names the `engagement` module; a cycle would break the one-way module flow (constitution XVI).

**Alternatives**: a new `replies` module (rejected: the runbook names `engagement`, and engagement events and replies belong together); importing `workshops` directly (rejected: cycle).

## R-02 The webhook foundation (feature 001 US5, built here)

**Decision**: build feature 001's design for inbound webhooks, unchanged in intent: `webhook_source` (key, verification mode, secret reference, previous secret reference with rotation deadline, timestamp window, size limit, PHI policy, enabled) and `webhook_event` (source, delivery id, received time, verification result `verified` / `failed` / `not_verifiable` / `blocked_phi` / `oversized`, processing status, duplicate count, raw headers and body unless blocked, oversized or expired). One public route `POST /api/v1/webhooks/{sourceKey}` with this order:

1. Unknown or disabled source: 404, nothing stored. Rate limit per source (*hypothesis* 120 per minute): 429, recorded as metadata.
2. Size limit on the raw stream (*hypothesis* 256 KiB): 413, recorded as `oversized` metadata.
3. PHI guard on the raw body for **every** delivery, including ones that will fail verification: a block stores metadata only (`blocked_phi`), answers 422 and stops.
4. Verification on the raw bytes (R-03); a failure is stored with its result, audited, answered 401 and never processed.
5. Store raw headers and body with the result, **then** de-duplicate on `UNIQUE (source_id, delivery_id)`: a repeat increments `duplicate_count`, answers 200 `duplicate` and enqueues nothing.
6. Enqueue one `webhooks.process` job keyed by the event id and answer 200 `accepted`. Processing is asynchronous and idempotent.

**Rationale**: spec FR-001 to FR-005, FR-043; feature 001 FR-029 to FR-032, FR-049 and SC-003. Storing before processing lets a failed processing step be retried from the raw copy.

**Alternatives**: processing inside the request (rejected: a slow or failing step would make the provider retry and duplicate); verifying after the guard only for verified deliveries (rejected: feature 001 requires the guard on every delivery).

## R-03 Verification: shared-secret HMAC and Amazon SNS signatures

**Decision**: two verification modes.

- `hmac_sha256` (feature 001's design; used by the fake provider, tests and any generic sender): HMAC-SHA256 over `timestamp + "." + raw body`, headers `X-Delivery-Id`, `X-Webhook-Timestamp`, `X-Webhook-Signature`; constant-time comparison; the current secret and, until the rotation deadline, the previous one; timestamp window ±5 minutes (*hypothesis*).
- `sns` (Amazon SES publishes events and received mail through Amazon SNS): verify the SNS message signature (SignatureVersion 2: RSA-SHA256; version 1 refused) over the canonical string the SNS documentation defines for `Notification`, `SubscriptionConfirmation` and `UnsubscribeConfirmation`. The signing certificate is fetched only from a URL matching `https://sns.<region>.amazonaws.com/…pem`, through a new `CertificateFetcher` provider interface (with a fake), and cached by URL. The URL comes from the unverified message, so this is the one outbound call made before verification: the allow-list is checked before any network call, redirects are not followed, the response has a timeout and a size cap, and an off-list URL fails verification with no fetch at all. The `TopicArn` must be one configured for the source. Timestamp window one hour (*hypothesis*; SNS redelivers with the original timestamp). A `SubscriptionConfirmation` is stored and shown to an administrator, who confirms it with one action (the confirmation URL is visited through the same allow-listed fetcher); nothing is confirmed automatically.

The pure parts (canonical strings, HMAC check, window check, URL allow-list) live in `packages/domain/src/webhooks` and are table-tested; the RSA verification uses `node:crypto`. **No new dependency.**

**Rationale**: spec FR-001, FR-004, FR-009; SES delivers both events and inbound mail through SNS, and SNS cannot sign with a shared secret.

**Alternatives**: trust SNS by IP range (rejected: not a verification); a vendor SDK (rejected: two small functions); auto-confirming subscriptions (rejected: an outbound call driven by inbound content).

## R-04 Normalising email events

**Decision**: the `webhooks.process` handler parses the stored body per source type. For SES events (`Delivery`, `Bounce` with `Permanent` or `Transient`, `Complaint`, `Reject`, `DeliveryDelay`, `Open`, `Click`, `Subscription`): the message is found by its provider message id. Delivered, deferred, bounced, complained and rejected call feature 009's `DeliveryEvents.record` (which stores the `delivery_event` and applies the opt-out for a hard bounce or complaint in the same transaction); a `Subscription` (provider-managed unsubscribe) calls `contacts.applyOptOut`; every kind also writes one `engagement_event`. Opens and clicks are stored only as engagement events (feature 009 adds no tracking; they appear only if the provider reports them). A message status follows a fixed precedence: complaint > hard bounce > rejected > delivered > deferred. A notification whose message is unknown is marked `unmatched` and re-tried by the `webhooks.rematch` tick and on each `message.sent` event; it has no effect until matched.

**Rationale**: spec FR-006 to FR-008; one opt-out path (009 R-12, R-16).

**Alternatives**: a second suppression path here (rejected: two writers could disagree).

## R-05 Inbound replies through SES receiving

**Decision**: SES receiving rules deliver each received message to an SNS topic with the full raw MIME message (Base64, up to 150 KB). The `inbound_reply` source type decodes it. A larger message (or one whose SNS wrapper exceeds the size limit) is never refused at the door: it is recorded as an `oversized` reply, shown to operators without its text, and the opt-out rule runs on whatever new text could be read within the limit (S3 delivery is out of scope). For the `ses_inbound` source the size limit is raised to cover the 150 KB message plus its Base64 and SNS wrapper (*hypothesis* 256 KiB). The fake provider can post replies to an HMAC source for tests and development.

**Rationale**: spec FR-015, FR-018; no new infrastructure beyond what 009 configured.

**Alternatives**: polling a mailbox (rejected: credentials and a new protocol); S3 delivery (deferred: larger messages are rare for replies).

## R-06 A small MIME reader in the domain package

**Decision**: a pure `readMime(raw)` in `packages/domain/src/replies/mime.ts`: headers (folded lines, RFC 2047 encoded words), nested `multipart/*` with boundaries, `quoted-printable` and `base64`, charsets UTF-8, US-ASCII and ISO-8859-1 (others decoded as UTF-8 with replacement); it returns `from`, `to`, `subject`, `messageId`, `inReplyTo`, `references`, `autoSubmitted` and list headers, the `text/plain` body (else the `text/html` body reduced to text), and a count of attachments, which are never stored or read. Size and nesting depth are bounded. Table tests over synthetic messages.

**Rationale**: replies need only headers and one text body; a bounded, tested reader avoids a dependency that would parse attachments.

**Alternatives**: a MIME library (rejected: a new dependency that reads attachments by default; can replace the reader later behind the same function).

## R-07 Only the new text counts

**Decision**: `newText(body)` removes quoted lines (`>`), everything after a reply separator (`On … wrote:`, `-----Original Message-----`, an Outlook `From: … Sent: …` header block, `________________`), and a signature after `-- `. The unsubscribe rule, the classification and the extraction read only the new text; the full body is kept for the operator view (subject to the PHI guard and retention).

**Rationale**: spec FR-017; an opt-out phrase quoted from our own footer ("unsubscribe") must not fire.

**Alternatives**: classify the whole thread (rejected: false opt-outs from quoted footers).

## R-08 Matching a reply to its message

**Decision**: when feature 009 sends, the provider's answer now includes the `Message-ID` header value it used (`EmailAccepted.messageIdHeader`: for SES `<{MessageId}@{region}.amazonses.com>`, for the fake and Mailpit the id they set); it is stored on the message as `thread_ref` (new nullable column). A reply is matched by its `In-Reply-To` or any `References` id equal to a stored `thread_ref`; failing that, by its sender address against the latest message sent to that address in the last 30 days (via the contact's email hash); otherwise it is unmatched and an operator can link it by hand (clarified 2026-12-03). Nothing is matched from the reply's content.

**Rationale**: spec FR-015 and the clarification.

**Alternatives**: a reply-to address per message (rejected: needs a receiving address per send and more DNS); subject matching (rejected: unreliable).

## R-09 The deterministic unsubscribe rule

**Decision**: `detectUnsubscribe(newText)` in `packages/domain/src/replies/unsubscribe.ts` matches a versioned phrase set (`unsubscribe-rules-1`, *hypothesis*, English): explicit opt-out verbs with a first-person object or a list/email object ("remove me", "take me off", "unsubscribe", "opt me out", "stop emailing/contacting me", "do not contact me", "no more emails"), with negations and other senses excluded ("don't remove me", "remove the duplicate rows", "remove Pat from the invite"). Output: `{ matched, ruleId, ruleVersion }`, no text. When it matches, `contacts.applyOptOut` runs for the **sender's** address (kind `unsubscribe`, source `reply`), in the same transaction as the reply is stored, before any model call. A corpus of at least 40 positive and 30 negative synthetic lines is the acceptance test (spec SC-004). The assistant's "unsubscribe request" classification never suppresses; it raises a flag for an operator, who confirms in one action.

**Rationale**: spec FR-019 to FR-021, SC-003, SC-004; constitution IX (unsubscribe is deterministic).

**Alternatives**: let the model decide (rejected by the guardrails); a single keyword "unsubscribe" (rejected: quoted footers and false positives).

## R-10 PHI before anything reads a reply

**Decision**: the guard runs on the decoded new text and the subject before the reply is stored in readable form. A block stores the reply as `held_phi` with sender, thread link and times but **no body**, audits it, still runs the unsubscribe rule on the in-memory new text (an opt-out must never be lost), and never calls a model. The inbox shows "held: possible patient information".

**Rationale**: spec FR-016, SC-005; acceptance criterion "reply content passes PHI guard before LLM".

**Alternatives**: quarantine the body for review (rejected for now: reply bodies are not a configured quarantine entry point; can be added later).

## R-11 The Reply Agent contract

**Decision**: `reply-classification@1.0.0` in `packages/ai-contracts`: `{ entityIds: { replyId }, category (nine values), confidence (band), rationale (≤300), extracts: [{ kind (problem, impact, owner, champion, economic_buyer, timing, funding, referral, next_step), text (≤300), quote (≤300) }] (≤12), injectionSuspected (boolean), reviewStatus: "unreviewed" }`, strict. The gateway `ModelInput` gains a strict `reply` block: the reply id and the new text as one data block (no address, no name of the contact). A verifier in `packages/domain` drops an extract whose quote is not in the new text (normalised) and one that names a person not in the quote. Off by default (`REPLY_AI`), with its own cost cap; output that does not fit is rejected and audited, and the reply stays unclassified.

**Rationale**: spec FR-022 to FR-028; constitution X, XI.

**Alternatives**: classify and extract in two calls (rejected: twice the cost for one reading).

## R-12 Drafting and sending a reply

**Decision**:

- **Drafting**: `reply-draft@1.0.0` returns statements of the same five kinds as feature 009's content draft, with claim ids chosen from the usable claims; the same verifier keeps a fact only when it equals a supplied claim. A person can write a draft by hand. Every draft version runs feature 009's `checkContent` (claims, support, personalisation with the account name, PHI, price). Drafts are offered only for replies classified interested, question, not now or wrong person, and never for out of office, auto-reply or unsubscribe request.
- **Approval**: a `reply_approval` row covers the exact draft version by text hash; the approver holds the restricted `replies.approve` right and may be the person who requested an AI draft; a holder writing by hand approves by sending (clarified 2026-12-03). AI and system actors hold no right.
- **Rendering**: the subject is `Re: ` + the original subject (feature 009's `checkMessage` gains a `genuineReply` flag that allows a `Re:` subject only for a real reply to a stored inbound message); the body is the draft statements, the original footer (sender organisation, postal address, the recipient's existing unsubscribe link) and the headers `In-Reply-To`, `References` and the two unsubscribe headers.
- **Send gate**: re-run feature 009's eligibility for the contact and refuse on `account_suppressed`, `contact_suppressed`, `unsubscribed`, `permission_refused`, `contact_erased`, `hard_bounce`, `complaint` (ICP fit and jurisdiction do not apply to answering someone who wrote to us; recorded as a hypothesis). Then a compare-and-set `approved → sending`, one attempt, the `EmailProvider` call, and the result; a retryable error waits and retries with the same key; an ambiguous error is `unconfirmed` and never retried (feature 009's classes). One send per draft version (`UNIQUE (draft_id, version_no)` on the send).

**Rationale**: spec FR-029 to FR-035; guardrail "AI-drafted replies require human approval".

**Alternatives**: put replies through the campaign pipeline (rejected: a campaign needs a reason per recipient, a content version and campaign approval, none of which fit a one-to-one answer).

## R-13 One engagement event model

**Decision**: `engagement_event` holds one row per underlying happening: `account_id`, `contact_id` (nullable), `category` (`external_signal`, `first_party_digital`, `human_confirmed_discovery`, `internal_delivery_capacity`), `kind`, `strength` (0 to 100), `weights_version`, `source_type`, `source_ref`, `occurred_at`, `recorded_at`, `reliable` flag (false for opens), `UNIQUE (source_type, source_ref, kind)`. Sources:

| Source | Kind | Category |
|---|---|---|
| `offer.requested` (006) | form_submitted, intake_submitted, session_requested | first_party_digital |
| `lead_magnet.downloaded` (006) | downloaded | first_party_digital |
| `workshop.requested`, `workshop.booked`, `workshop.held` (007) | session_requested, booked, attended | first_party_digital |
| No-show (007 records the state but emits no event) | missed | internal_delivery_capacity, read through the `WorkshopFacts` port by the projector tick (workshops moved to `no_show` since the last run) |
| `problem.validated`, `economic_buyer.identified`, `funding_path.confirmed` (008) | pain_confirmed, owner_identified, funding_confirmed | human_confirmed_discovery |
| `message.sent` (009) and SES events | sent, delivered, deferred, bounced, complained, opened, clicked | internal_delivery_capacity (opened and clicked: first_party_digital) |
| Inbound reply | replied (or auto_replied, out_of_office) | first_party_digital |
| `signal.reviewed` approved (003) | signal_approved | external_signal |

A **projector** reads the outbox from a stored cursor (`engagement_projection_cursor`), maps the event types above, looks up account and contact through the owning module's public index or a port (R-01), and inserts with `INSERT OR IGNORE` on the unique key, so a record reported again is not duplicated; an edit of the original record does not change the stored event. The **backfill** (clarified 2026-12-03) is the projector run from the start of the outbox (every record since feature 006 emitted its event in the same transaction), safe to re-run. The projector runs as the `engagement.project` job every minute (*hypothesis*) and is idempotent.

**Rationale**: spec FR-010 to FR-014 and FR-013a; one consistent history for feature 011.

**Alternatives**: register dispatcher handlers (rejected: no dispatcher runs in the process today, ADR-023; a cursor projector needs none and is replayable); copy rows from each module's tables (rejected: reaching into other modules' tables).

## R-14 Weights

**Decision**: `engagement-weights-1` (*hypothesis*, data in `packages/domain/src/engagement/weights.json`): opened 2 (unreliable), clicked 10, sent 0, delivered 0, deferred 0, bounced 0, complained 0, downloaded 40, form_submitted 70, intake_submitted 80, session_requested 75, booked 80, attended 95, missed 10, replied 90, auto_replied 0, out_of_office 0, pain_confirmed 95, owner_identified 90, funding_confirmed 95, signal_approved 30. Each event stores the version used. A test asserts opens never outrank a reply, a form submission or attendance (spec SC-008).

**Rationale**: spec FR-012; integers avoid floating-point drift and read easily.

**Alternatives**: compute strength at read time (rejected: history would change with the table; the version is recorded instead).

## R-15 From an extract to buyer-confirmed evidence

**Decision**: confirming an extract calls `signals` (public index) to record one signal: type `buyer_reply_statement` (new, seeded in the current taxonomy, category I first-party), source kind `buyer_statement` (the existing seeded source), evidence status `buyer_confirmed`, observation = the (possibly edited) wording, excerpt = the original quote, linked to the account and the contact, with the confirming person. The extract row keeps the signal id. Rejection is recorded; AI and system actors are refused. A person named in an extract is recorded in the observation only; no contact is created (spec FR-038).

**Rationale**: spec FR-036 to FR-038; constitution II.

**Alternatives**: a separate "buyer statement" table (rejected: the evidence chain already reads signals).

## R-16 Events

**Decision**: strict identifier-only payloads in `packages/domain/src/events/feature010.ts`: `engagement.recorded` {engagement_event_id, account_id, kind, category}, `message.replied` {reply_id, message_id|null, account_id|null}, `message.unsubscribed` {contact_id, source: `provider` | `reply_rule` | `reply_confirmed`}, `reply.classified` {reply_id, category, by: `assistant` | `operator`}, `reply.sent` {reply_id, draft_id}, `buyer_statement.confirmed` {extract_id, signal_id}. `message.sent` already exists (feature 009).

**Rationale**: spec FR-040; the runbook's three message events plus what features 011 and 012 need.

## R-17 Permissions

**Decision** (clarified 2026-12-03; mapping a hypothesis): `engagement.read` and `replies.read` (every read-only role and above), `replies.triage` (classify, draft, link unmatched: operators, service leads, research analysts), `replies.approve` (restricted: approve and send; service leads, campaign approvers, administrators), `buyer_statements.confirm` (operators, service leads, research analysts), `webhooks.manage` (restricted: sources, secrets references, subscription confirmation; administrators). The existing `webhooks.read` (feature 001) reads deliveries.

## R-18 Retention

**Decision**: a daily `engagement.retention` job removes `webhook_event` raw headers and bodies after 90 days (metadata kept; feature 001 default, open question #24) and reply bodies and new text after 90 days as well (3 months, decided by the project owner 2026-12-03); links, classifications, extracts' statuses, signals and engagement events stay. Every run is audited with counts only.

## R-19 Configuration

**Decision** (each labelled where it is a hypothesis): `REPLY_AI` (default off), `REPLY_AI_CAP` (falls back to `CONTENT_AI_CAP`), `WEBHOOK_MAX_BODY_BYTES` (262144), `WEBHOOK_RATE_PER_MINUTE` (120), `WEBHOOK_HMAC_WINDOW_SECONDS` (300), `WEBHOOK_SNS_WINDOW_SECONDS` (3600), `WEBHOOK_SNS_TOPIC_ARNS` (comma-separated allow-list), `WEBHOOK_SECRET_<SOURCE>` and `WEBHOOK_PREVIOUS_SECRET_<SOURCE>` (secrets by reference; the `webhook_source` row stores the variable name only), `REPLY_BODY_RETENTION_DAYS` (90, decided), `WEBHOOK_RAW_RETENTION_DAYS` (90), `ENGAGEMENT_PROJECT_EVERY_SECONDS` (60). Production refuses an `hmac_sha256` source without its secret and an `sns` source without topic ARNs.

## R-20 Screens

**Decision**: a reply inbox (filters: unread, category, held, unmatched, needs opt-out confirmation), a reply page (the new text, the suggested and set category, the extracts to confirm, edit or reject, the draft with findings and the approve-and-send control for holders of `replies.approve`), an engagement history panel on the account page (category filter), and an administrator page for webhook sources and pending SNS subscription confirmations. Controls show only for holders of each right; the API enforces every right.

## R-21 Testing

**Decision**: table tests for HMAC and SNS verification (a recorded synthetic SNS message signed with a test key generated in the test), the window and URL allow-list, the MIME reader, `newText`, the unsubscribe corpus (≥40 / ≥30), the weights, the extract verifier and the event schemas; integration tests for ingress (valid, wrong signature, stale, oversized, PHI, concurrent duplicates, unknown source, rate limit), event normalisation and suppression, unmatched and rematch, replies (matching three ways, held PHI, opt-out with the model off, classification with the fake model, injection, invalid output), drafts and approval and send (blocking finding, edit after approval, unsubscribed after drafting, AI refused, idempotent send), extract confirmation, the projector and backfill (idempotent), retention; contract tests for every operation; audit coverage for every write route (the public webhook route exempt with its own audit tests, as feature 001 planned); screen tests; a Playwright test on request.

## R-22 Hypotheses

Weights (R-14), the unsubscribe phrase set (R-09), the timestamp windows, the size limit, the rate limit, the reply match window (30 days), the role mapping, the projector interval, and "fit and jurisdiction do not gate a reply" (R-12). All configurable or versioned data; open question #59.

Retention is not a hypothesis: the project owner set 3 months (90 days) for raw webhook bodies and reply text on 2026-12-03.
