# Research: Content and Communication

Decisions taken in planning. Numeric and structural defaults are **hypotheses** unless stated, and are tracked in open question #57. The business source sections 14, 15, 23.4 and 28 are not in the repository; the decisions below rest on the runbook entry for feature 009, the guardrails, the glossary, the constitution, Scenarios E and F, the clarified spec, and the existing code of features 001 to 008. No `NEEDS CLARIFICATION` remains.

## R-01 Module boundaries and how `content` and `campaigns` reach the others

**Decision**: behaviour lands in the two existing stub modules.

- `content` holds content opportunities, content assets and their versions, the content checks, the review of a version and the drafting assistant. It does not know about campaigns.
- `campaigns` holds campaigns, recipients, eligibility, messages, approvals, the send pipeline, unsubscribe, delivery events, the sender identity and the email-compliance policy. It imports `content` through its public index (one way); `content` never imports `campaigns`.

Both reach other modules **only through their public `index.ts`**. New read-only exports are added where a module lacks one:

| Needs | From | Through |
|---|---|---|
| a validated, current hypothesis and its evidence (supporting and contradicting) | `hypotheses` | new read-only `hypothesisForContent(tx, id)` |
| approved, current signals by id | `signals` | new read-only `signalsByIds(tx, ids, now)` |
| an account's current ICP fit | `icp` | new read-only `currentFit(tx, accountId)` |
| an offer's key, status and capacity | `offers` | `offerFacts`, plus a read-only `capacityOf(tx, offerId, at)` |
| the routing result for a contact and offer, for "why this offer" | `offers` | new read-only `latestRecommendation(tx, accountId, contactId)` |
| the account's recorded country | `accounts` | new read-only `accountFacts(tx, accountId)` |
| a contact, suppression, permission basis, role | `contacts` | `contactById`, `checkSuppression`, `latestBasis`, `buyerRoleOf` (public); new `applyOptOut(tx, ...)` (R-12) |
| consent withdrawn | `engagement` | `consentWithdrawn` (public) |
| the claim checker and usable claims | `claims` | `checkText`, `coverReport`, `usableClaims`, `getClaim` (public) |
| queueing and running jobs | `jobs` | `JobService` (public) |
| the language model | `providers` | `LlmGateway` |

**Rationale**: constitution XVI and the one-way flow the feature map implies (005, 006 to 009).

**Alternatives**: one `communications` module (rejected: the stubs exist and content has no dependency on sending); reading other modules' tables directly (rejected: breaks the boundary rule).

## R-02 A content opportunity is created only from a validated problem or a cluster of signals

**Decision**: `content_opportunity` stores the ICP, persona (a role key from the stakeholder roles of feature 002), offer, substantive point (at most 500 characters), status and author. Its sources are rows in `content_opportunity_source`: a **hypothesis** (kind `hypothesis`), or **signals** (kind `signal`), or evidence records, each with a role `supporting` or `contradicting`.

- A hypothesis source must be `validated` and not stale.
- A **signal cluster** is at least three approved, current signals of the same signal type, chosen by the operator (a hypothesis); pending, rejected or stale signals do not count.
- An excluded or on-hold ICP, an inactive offer, or an offer with capacity exhausted refuses or flags the opportunity (spec FR-001 to FR-003).
- Status moves (`idea`, `drafting`, `in_review`, `approved`, `retired`) are append-only history rows with who and why. `retired` is final. A source that later becomes rejected or stale **flags** the opportunity when read; nothing is stored.
- Example themes (spec FR-004) are a fixed list in `packages/domain/src/content/themes.ts`, labelled hypotheses; a theme only pre-fills the form.

**Rationale**: spec FR-001 to FR-004, constitution I and VII.

**Alternatives**: allow an opportunity from any hypothesis (rejected: content from untested problems is the failure the feature prevents); store the flag (rejected: it would go stale).

## R-03 Content is structured statements, and a fact statement is an approved claim

**Decision**: an asset (`content_asset`) is the head for one piece; each save is an append-only `content_asset_version` with three parts, `core`, `persona` and `account`, each an ordered list of **statements**:

```
{ id, kind: "fact" | "framing" | "question" | "cta" | "substantive", text, claimId?, claimVersionNo? }
```

- A `fact` statement must carry a `claimId` and its text must equal the claim's text when linked (a statement is chosen from the usable claims, which is what the claim checker already treats as covered). A `fact` with no claim, or whose text no longer equals the claim, is **unsupported**.
- `substantive` statements are the practical point (what the reader can use); `cta` names the offer; `framing` and `question` carry no factual claim.
- The version also stores `content_claim_link` rows (version, claim id, claim version) so "which content relies on this claim" is one query (spec FR-008), and `claim_state_at_save` is not stored: the state is read when needed.
- A version's `text_hash` covers every statement, in order, for the approval record.

**Rationale**: the claim checker (feature 005) decides a flag is covered when the whole sentence equals a usable claim, so statements built from claims are covered by construction; free text is still run through the checker for restricted phrases.

**Alternatives**: free text with inline claim markers (rejected: no reliable link between a sentence and its claim); a claim reference without the text (rejected: the sentence on the page could then differ from the claim).

## R-04 The checks on content, in one deterministic bundle

**Decision**: `checkContent(version, context)` in `packages/domain/src/content` returns findings, each with a code, the statement id, a severity (`blocking` or `advice`) and a suggested fix. It runs, in this order:

1. **Claims**: the feature 005 checker over every statement's text (restricted phrases such as "AI-ready", SLA, SOC 2, an outcome figure, a case-study figure, a price) with covered or uncovered flags; an uncovered flag is blocking and its suggestion is removal.
2. **Unsupported facts**: any `fact` statement with no valid claim (blocking).
3. **Claim state**: a linked claim that is no longer approved with valid evidence (blocking; the version needs re-review).
4. **Structure**: at least one `substantive` statement before the `cta`; the `cta` names an active offer with capacity (blocking).
5. **Personalisation** (R-05) on the persona and account parts (blocking).
6. **Boundary**: the PHI guard over every text (blocking, holds the content) and the wording check for a price of a paid engagement.

A review that approves a version needs zero blocking findings. The checker is the same code whether a person or the assistant wrote the text. It never calls a model.

**Rationale**: spec FR-006 to FR-012 and Scenario E; constitution V and IX.

**Alternatives**: let the assistant self-check (rejected: constitution IX); run only at approval (rejected: findings should show while editing).

## R-05 Personalisation rules are patterns plus allowed inputs

**Decision**: `personalisationFindings(text, inputs)` flags, deterministically:

- **Tracked behaviour**: an observer verb (noticed, saw, spotted, tracked, watched, monitored, "we can see", "I see") near a second-person subject and a tracked action (visited, opened, clicked, viewed, read, downloaded, browsed, looked at, engaged), in either order; "since you" and "after you" with a tracked action; "your recent visit", "your activity", "your browsing", "your engagement".
- **Private inference**: a second-person claim about budget, internal problems, struggling, intent, interest level, score or readiness ("you probably have budget", "your team is struggling", "your intent score", "you are ready to buy"), or any mention of lead score, ICP fit or intent.
- **Hypothesis as a statement**: a hypothesis text rendered as an assertion about the recipient; allowed only as a `question` statement kind.
- **Allowed**: the recipient's role (from the contact record), a public fact with its source reference, and what the recipient told Netspective (a form answer or a recorded request). A line that thanks the recipient for a request they themselves made is allowed.

Each personal statement stores `inputs: [{ kind: "role" | "public_fact" | "recipient_provided", ref }]`. A line with no allowed input is blocking. A fixed table maps each finding code to a neutral suggestion. The patterns live in data (`personalisation-rules.json`, versioned) with a table-tested corpus of passing and failing lines.

**Rationale**: spec FR-013 and FR-014; constitution XIV.

**Alternatives**: ask a model to judge "creepiness" (rejected: constitution IX and unrepeatable).

## R-06 The assistant drafts and advises; two contracts, both advisory

**Decision**: two schema-validated contracts in `packages/ai-contracts`, both with `reviewStatus: "unreviewed"` and no field that can approve or send:

- **`content-draft@1.0.0`** (the runbook's "ContentOpportunity" contract): entity ids, the three parts as statements with `claimId` chosen from the claims in the model input, inferences marked as inferences with evidence ids, unknowns, a confidence band, a concise rationale. A statement of kind `fact` must carry a `claimId` from the supplied list; the verifier in `packages/domain` drops any that does not match the claim's text.
- **`claim-review@1.0.0`** (the runbook's "ClaimReview" contract): for a given version, per-statement advice: suggested claim id, suggested rewording to match a claim, or suggested removal. It never sets a finding's result; the deterministic checker does.

The gateway `ModelInput` gains a strict `content` block (opportunity ids, the usable claims as id and text, persona role, evidence texts). A drafted version is stored as a normal version (`source = assistant`, model and prompt versions recorded) and is never approved by it. Off by default (`CONTENT_AI`), with its own cost cap; hand-writing works unchanged.

**Rationale**: constitution VIII, X and XI; spec FR-010 and FR-011.

**Alternatives**: one combined contract (rejected: drafting and review are separate requests with different inputs); let the model call the checker (rejected: no tools for agents handling untrusted content).

## R-07 A campaign, its states, and what a recipient is

**Decision**: `campaign` is the head: ICP, offer, content asset and the approved content version it uses, the qualifying hypothesis, the author, the **kind** (`first_time` or `repeat`, computed at build from earlier sent campaigns for the same offer and ICP and stored), `approval_reasons` (stored list, may be empty) and a state: `draft`, `awaiting_approval`, `approved`, `sending`, `completed`, `cancelled`. State moves are append-only history. `campaign_recipient` is one row per account-and-contact pair with the stored reason and eligibility snapshot (R-08, R-09) and a state: `included`, `excluded`, `skipped`, `sent`, `failed`, `unconfirmed`.

The campaign uses a **content version**, never the asset head, so a later edit cannot change an approved campaign. A campaign for an offer with exhausted capacity, or whose content version is not approved, is blocked.

**Rationale**: spec FR-015 to FR-017, FR-024.

**Alternatives**: a campaign that follows the latest content (rejected: approval would not cover what is sent).

## R-08 Eligibility is a pure, versioned, ordered function evaluated twice

**Decision**: `evaluateEligibility(facts)` in `packages/domain/src/campaigns` returns `{ eligible, reasons[], ruleVersion, checks[] }` where `checks` lists every rule with its result and the fact it read. The fixed order, all of which run (the result lists every reason that applies): `account_suppressed`, `contact_suppressed`, `unsubscribed`, `permission_refused`, `account_excluded`, `fit_not_priority`, `personal_email`, `contact_erased`, `hard_bounce`, `complaint`, `jurisdiction_not_covered`.

- Suppression, consent and the permission basis use the **existing** functions of features 002 and 006 (`checkSuppression`, `consentWithdrawn`, and `hasCommunicationPermission` from `packages/domain/src/routing`). Under the clarified rule only a recorded refusal or withdrawal excludes; a contact with a recorded source and basis and no refusal is eligible. A contact with no recorded source (no basis) is excluded as `permission_refused`, because feature 002 records a source for every contact and one with none is outside its guarantees.
- `unsubscribed`, `hard_bounce` and `complaint` are read from the `email_optout` table (R-12), not from free-text suppression reasons.
- `personal_email` uses the personal-domain list that feature 006 already keeps.
- `jurisdiction_not_covered`: the account's country (R-20) must be in the approved email-compliance policy's covered list; an unknown country is not covered.
- The function is run when a recipient is added or the campaign is re-evaluated (build time) and again by the send job immediately before the provider call (send time). Each run stores a snapshot row; the build snapshot stays with the recipient, and each send-time check appends a `eligibility_check` row.
- No operation lets a person or the assistant override a reason in this feature. An assistant recommendation is shown as advice only.

**Rationale**: spec FR-018 to FR-020; Scenario F; constitution IX.

**Alternatives**: store eligibility as a flag (rejected: it would go stale); allow an operator override (rejected by the spec).

## R-09 "Why this person, why this offer, why now" is built from stored facts

**Decision**: `buildRationale(facts)` is a pure function that returns four parts, each `{ text, evidenceRefs[], contradictingRefs[] }` (constitution XII: why this, why now, why this person, and what would change it):

- **Why this person**: the contact's buyer role and relationship to the account (feature 002), and the stakeholder status; required.
- **Why this offer**: the latest routing recommendation for this account and contact (feature 006) naming this offer, plus the offer's capacity state; required. If the routing result recommends another offer, the recipient cannot be added.
- **Why now**: the validated hypothesis (or an uncertain one, flagged) and the freshest approved signal with its date; required. A recipient with no part cannot be added.
- **What would change it**: the conditions, from fixed templates over the same facts, that would remove the recipient or change the offer: the contact unsubscribing or refusing, the hypothesis being rejected or going stale, the contradicting evidence being confirmed, the offer's capacity running out, the routing result naming another offer; always present.

The text is built from fixed templates over those facts (no model). The result is stored with the recipient as `eligibility_rationale` with the ids and dates it read, and does not change when the underlying data changes. A rationale that rests on an uncertain hypothesis sets the message's `uses_uncertain_hypothesis` flag (R-10).

**Rationale**: spec FR-015; constitution I and XII.

**Alternatives**: let the assistant write the rationale (rejected: it would be a model statement about a person that a human then approves on trust).

## R-10 Approval is a record over exact message versions, never over a campaign name

**Decision**: `approvalReasons(ctx)` in `packages/domain/src/campaigns` returns the reasons a message needs approval, with the rule version (`approval-rules-1`):

| Reason | Applies when |
|---|---|
| `first_time_campaign` | the campaign kind is `first_time` |
| `high_value_personalised` | the message has persona or account personalisation and the recipient's account has strong ICP fit, or the account is named in the message (hypothesis; configurable) |
| `case_study_evidence` | any statement relies on a claim whose evidence class is internal case-study |
| `uncertain_hypothesis` | the rationale rests on a hypothesis that is not validated |

An empty list means no approval is required; the message can then be queued by a holder of the send right. In all other cases a `message_approval` row (decision `approve` or `reject`, approver, time, reasons, rule version, the content version's `text_hash`, the claims relied on) is written, and `message_approval_message` rows link it to each message it covers. The approver must hold `campaigns.approve` (restricted) and must not be the author of the campaign, the content version or the personalisation (spec FR-022). An AI or system actor holds no permission. A change to a message creates a **new message version** (new row), which no approval covers. Approvals are append-only; a rejection needs a reason and returns the campaign to `draft`.

The send job's pre-send check (R-14) requires, for a message that needs approval, a `message_approval_message` link to an `approve` row whose `text_hash` equals the message's, and whose content version is still approved.

**Rationale**: spec FR-021 to FR-024; constitution VIII.

**Alternatives**: one approval per campaign (rejected: a recipient added afterwards would be covered silently); mutable approval flag (rejected: no record).

## R-11 Rendering is deterministic and checked before it is stored

**Decision**: `renderMessage(version, recipient, identity, unsubscribeUrl)` in `packages/domain/src/campaigns` builds subject, HTML and plain-text bodies from the content version's parts, the recipient's personal statements and a fixed footer (sender organisation, postal address, unsubscribe link, one line saying why they received it). It HTML-escapes everything and uses no remote images or trackers. `checkMessage(rendered, identity, policy)` then verifies, with codes:

- the postal address, the visible unsubscribe link and the one-click headers are present in both the HTML and the text;
- the from-domain equals the verified sending subdomain and the reply-to is the identity's monitored mailbox;
- no hidden text (display none, zero font size, matching foreground and background colour, zero-width characters), no link whose visible domain differs from its target, no subject that fakes a reply or forward or is all capitals, no randomised wording markers, no more than a set number of links;
- no restricted claim left uncovered, and no personalisation finding.

A message that fails `checkMessage` cannot be stored as `approved`-eligible; it is stored as `blocked` with the findings. The checks are plain code with table tests and a corpus.

**Rationale**: spec FR-031 to FR-033.

**Alternatives**: render at send time only (rejected: the approver must approve exactly what will go); a template engine dependency (rejected: fixed templates need none).

## R-12 Unsubscribe: signed token, immediate effect, one rule everywhere

**Decision**: `unsubscribe_token` rows are issued with each message (token = base64url of the campaign recipient id and an HMAC-SHA256 under `UNSUBSCRIBE_SIGNING_KEY`; the row stores a hash of the token, never the token). Public routes:

- `GET /api/v1/public/unsubscribe/:token` returns what the page needs to show (the organisation name and a generic confirmation text; nothing about the address) or a generic refusal.
- `POST /api/v1/public/unsubscribe/:token` (also the target of the `List-Unsubscribe-Post: List-Unsubscribe=One-Click` request, RFC 8058) records the opt-out and returns 200 whether or not it already applied.

Each message carries two addresses for this: the **visible link** `{PUBLIC_BASE_URL}/public/unsubscribe/{token}`, which opens the web page, and the **one-click header** `List-Unsubscribe: <{PUBLIC_BASE_URL}/api/v1/public/unsubscribe/{token}>` with `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, which a mail client posts to directly.

Applying an opt-out calls a new `contacts.applyOptOut(tx, { contactId, emailHash, kind, source })`, which writes the `email_optout` row (kind `unsubscribe`, `hard_bounce` or `complaint`) **and** a suppression record in the same transaction, so feature 006 routing and every other feature honour it at once. Tokens do not expire. A bad token returns the same generic result as a valid one that has no effect, so existence is not revealed. Every address of the same hash across accounts is covered. The send job re-checks before sending (R-14), so queued messages stop.

The new web page `/public/unsubscribe/[token]` shows the confirmation and posts. The route is public and rate limited like the other public routes.

**Rationale**: spec FR-032 and Scenario F; constitution IX and XIV.

**Alternatives**: unsubscribe through a signed-in screen (rejected: a recipient has no account); expiring tokens (rejected: an old message must still work).

## R-13 `EmailProvider`: an interface, a fake, a Mailpit dev adapter and a hand-signed SES adapter

**Decision**: `packages/providers/src/interfaces/email.ts` defines:

```
send(request): ProviderResult<{ providerMessageId, acceptedAt }>
checkDomain(domain): ProviderResult<{ verified: boolean, dkimVerified: boolean }>
```

with `request` = from (name and address), reply-to, to, subject, html, text, headers (including `List-Unsubscribe` and `List-Unsubscribe-Post`), an optional template name and variables, and a `tags` map of identifiers only. Errors are typed: `retryable` (throttled, connection refused before the request was sent), `permanent` (rejected address, unverified identity, invalid content) and **`ambiguous`** (timeout or reset after the request was sent), which is never retried blindly.

- **`FakeEmail`** (in-memory) records every request, can be scripted to fail in each way, and is the default in tests.
- **`MailpitEmail`** posts to a local Mailpit's HTTP send API; development only, refused in production.
- **`SesEmail`** calls the SES v2 REST API (`SendEmail` with `Content.Simple.Headers`) and `GetEmailIdentity`, signing requests with SigV4 using `node:crypto` and `fetch`. **No new dependency.** Credentials come from the environment only and never reach a log or an error. It lives in `packages/providers/src/adapters` (the only place a vendor API may appear, constitution XV).

Amazon SES is the first real adapter (clarified 2026-12-02). It is chosen for separately signed requests with custom headers, bounce and complaint notifications that feature 010 can verify, and a low per-message cost. Real sending needs `EMAIL_SEND_ENABLED=true`, a provider of `ses`, credentials, and a verified sender identity; otherwise messages wait (spec FR-026).

**Rationale**: spec FR-025, SC-011; constitution XV.

**Alternatives**: the AWS SDK (rejected for now: a new dependency for one call; the interface lets it replace the hand-signed client later); SMTP through a library (rejected: a dependency and no typed errors); Postmark or Mailgun first (rejected: both restrict cold outreach more narrowly; any can be added behind the same interface).

## R-14 The send pipeline: queue, release, send job, pre-send re-check

**Decision**:

1. **Queue** (`campaigns.send` right): for each message that is approved (or needs no approval) and whose recipient is `included`, the state becomes `queued` and a `message.queued` outbox event is written in the same transaction as the state change.
2. **Release**: the dispatcher handler for `message.queued`, and a recurring `email.release` tick, call the **releaser**, which enqueues `email.send` jobs (`JobService.enqueue`) for as many queued messages as the rate limits allow now (R-15) and whose `retry_after` has passed. The job's idempotency key is `{campaign_recipient_id}:{message_version}:{attempts}`, so one try of the same pair cannot have two jobs; at most one email per pair is guaranteed by the layers in point 5, not by the job key alone.
3. **Send job** (a worker handler): in one transaction it re-reads the message and runs, in order: the message is still `queued`; the approval link and hash (R-10); the content version is still approved and its claims still usable; eligibility again (R-08) with its result stored; the sender identity is verified and the policy covers the jurisdiction; sending is switched on. Any failure marks the message `skipped` with the code (a held message stays `queued` for conditions that can clear: sending off, identity unverified); nothing is sent. It then does a compare-and-set `queued → sending` (a second runner sees no row to change), writes a `send_attempt` row, calls the provider, and records the result: `sent` with the provider message id, `failed` with a code, or `unconfirmed` for an ambiguous error.
4. **Retries and outages**: a `retryable` error (throttling, the provider unavailable, a connection refused before the request was sent) records the attempt, returns the message to `queued` with `retry_after` set by backoff (capped at one hour), and completes the job without failing it; the releaser picks it up again when `retry_after` passes. There is no final failure for a temporary error: the campaign stays approved and waiting (spec US7 scenario 6), and after `EMAIL_MAX_ATTEMPTS` tries the campaign shows the notice `provider_unavailable` to the operator. A `permanent` error is recorded, the message becomes `failed` and it is not retried. An `ambiguous` error makes the message `unconfirmed`; it is not retried; an operator sees it and decides.
5. Idempotence has four layers: the unique job key per try, `UNIQUE (campaign_recipient_id, message_version)` on messages, the compare-and-set state change, and the stored `provider_message_id`.

**Rationale**: spec FR-019, FR-021, FR-027 and the acceptance criterion on idempotency; constitution VIII and IX.

**Alternatives**: send directly from the request (rejected: no retry or rate control); a queue library (rejected: the interim job service exists, ADR-015; the runbook's pg-boss arrives with Postgres).

## R-15 Rate limits are counted from the attempt log

**Decision**: `rateAllowance(now, attempts, limits)` is pure: it counts `send_attempt` rows of outcome `sent` or `ambiguous` in the last second, the last hour and, per recipient domain, the last hour, and returns how many may start. Defaults (hypotheses, configurable): 2 per second, 200 per hour, 20 per recipient domain per hour. The releaser enqueues no more than the allowance; the send job checks again and, if over, throws a typed `rate_limited` error that backs off without recording a failed attempt. Nothing is dropped.

**Rationale**: spec FR-028; no separate counter to drift.

**Alternatives**: an in-memory token bucket (rejected: lost on restart and wrong across processes).

## R-16 Delivery events are stored and applied here; they are received in 010

**Decision**: `DeliveryEvents.record(tx, event)` stores a `delivery_event` (kind `delivered`, `deferred`, `bounced_hard`, `bounced_soft`, `complained`, `rejected`), with the provider's event id for deduplication (`UNIQUE (provider, provider_event_id)`), updates the message's projected status, and for `bounced_hard` and `complained` calls `applyOptOut` in the same transaction. A soft bounce is stored and never suppresses. Feature 010 owns the signed webhook endpoint, verification and normalisation, and calls this function. Tests in this feature call it directly.

**Rationale**: spec FR-029 and the 009/010 boundary in the runbook.

**Alternatives**: build the webhook here (rejected: runbook assigns it to 010).

## R-17 Sender identity and the email-compliance policy

**Decision**: `sender_identity` is a single active row (versioned, append-only): from-name, sending subdomain, reply-to address, postal address, `domain_status` (`unverified`, `verified`), `verified_at` and the provider's check result. `verify` calls `EmailProvider.checkDomain`; only `verified` identities can send. A change to the identity creates a new version and voids approvals made against the old one (the message carries the identity version). `email_compliance_policy` is versioned data, `covered_jurisdictions` (initially `["US"]`), `rules_json` (the footer and header requirements), a rationale, proposed by one person and approved by a different person holding `email.settings.approve` (the same pattern as 008's rule set). Version 1 is seeded as the baseline hypothesis (US commercial-email rules).

**Rationale**: spec FR-026, FR-033, FR-034; constitution VI-style versioned policy.

**Alternatives**: a per-campaign sender (rejected by the clarification).

## R-18 Permissions and roles

**Decision**: nine new permissions: `content.read`, `content.edit`, `content.approve` (restricted), `campaigns.read`, `campaigns.edit`, `campaigns.approve` (restricted), `campaigns.send`, `email.settings.manage`, `email.settings.approve` (restricted). Mapping (a hypothesis, open question #57):

| Role | Permissions |
|---|---|
| all readers (the `READERS` set) | `content.read`, `campaigns.read` |
| `gtm_operator` | `content.edit`, `campaigns.edit`, `campaigns.send` |
| `research_analyst` | `content.edit` |
| `sales_service_lead` | `content.edit`, `campaigns.edit`, `campaigns.send`, `email.settings.manage` |
| `campaign_approver` | `content.read`, `campaigns.read`, `content.approve`, `campaigns.approve`, `email.settings.approve` |
| `administrator` | all (already) |

An AI or system actor holds none (the services refuse non-human actors). Hiding a control is a convenience; every route is checked in the service.

**Rationale**: spec FR-036; constitution VIII.

**Alternatives**: let a service lead approve (rejected: the spec names campaign approvers and administrators).

## R-19 Events (identifier only)

**Decision**: six events, strict Zod payloads in `packages/domain/src/events/feature009.ts`, each written in the same transaction as its change: `content.approved` {content_asset_id, version_no, opportunity_id}; `campaign.approved` {campaign_id, approval_id}; `message.queued` {message_id, campaign_id}; `message.sent` {message_id, campaign_id, provider}; `message.skipped` {message_id, campaign_id, reason}; `contact.unsubscribed` {contact_id, kind}. No address, name, subject, text or amount.

**Rationale**: spec FR-037; feature 010 and 012 read them.

## R-20 The account's country is a new nullable column

**Decision**: the account table has `geography` (free text) but no country. Migration `0027` adds `country` (ISO 3166-1 alpha-2, nullable) to `account`, and the existing account `PATCH` accepts it (a small change in the `accounts` module). The jurisdiction rule reads only this column; null is "not covered". Existing accounts stay null until set, so nothing is sent to an account until its country is recorded.

**Rationale**: the clarified rule (jurisdiction from the account's recorded country).

**Alternatives**: parse `geography` (rejected: unreliable); a per-contact country (rejected: no source for it).

## R-21 Configuration (all hypotheses unless stated)

| Variable | Default | Meaning |
|---|---|---|
| `EMAIL_PROVIDER` | `fake` | `fake`, `mailpit` or `ses`; production refuses `fake` and `mailpit` when sending is on |
| `EMAIL_SEND_ENABLED` | `false` | master switch; off means messages wait |
| `MAILPIT_URL` | unset | the local Mailpit HTTP address (development) |
| `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | unset | SES credentials; secrets, environment only |
| `UNSUBSCRIBE_SIGNING_KEY` | dev placeholder | HMAC key; at least 32 characters; required in production |
| `PUBLIC_BASE_URL` | unset | base of the unsubscribe link; required when sending is on |
| `EMAIL_RATE_PER_SECOND` / `_PER_HOUR` / `_PER_DOMAIN_PER_HOUR` | 2 / 200 / 20 | R-15 |
| `EMAIL_MAX_ATTEMPTS` | 5 | temporary-error tries before the operator sees `provider_unavailable`; the message keeps waiting |
| `CONTENT_AI`, `CONTENT_AI_CAP` | `off`, the workshop cap | the drafting assistant |
| `CAMPAIGN_MAX_RECIPIENTS` | 500 | per campaign |

**Rationale**: the same fail-fast configuration as earlier features; no secret is committed.

## R-22 Audit and the PHI guard

**Decision**: every create, change, draft, check result, review, approval, rejection, queue, release, send attempt, skip, failure, unsubscribe and refusal writes an audit record in the same transaction (a refusal in its own, codes only). The record holds identifiers, states, versions and codes: never a body, a subject, an address, a name or a note. Every free text (content, personal lines, rejection reasons, notes) passes the PHI guard and the content wording check; a violation refuses the whole entry. Outbound payloads to the provider are checked with the guard once more, so a body that somehow carries patient-like text is not sent.

**Rationale**: spec FR-035 and FR-039; constitution IV.

## R-23 The screens

**Decision**: a **Content** area (`/content`, `/content/[id]`): opportunities, an asset editor with statement-by-statement claim links and highlights, the findings list with the suggested removal, the assistant panel and the review; a **Campaigns** area (`/campaigns`, `/campaigns/[id]`, `/campaigns/approvals`): the build form, the recipient table with the three reasons and the excluded list with its rule, the message preview (HTML and text) with the footer and headers, the approval queue (author and approver visible, reasons, claim highlights, recipients covered), the send panel and delivery status; a **Settings** page for the sender identity and compliance policy; a public **unsubscribe** page. Controls appear only for holders of the permission; the API enforces every right.

**Rationale**: spec SC-010 and the runbook's UI line.

## R-24 Testing strategy

**Decision**: table tests for eligibility (every reason, combinations, order, both times), approval reasons, personalisation corpus, message checks, rate allowance, and the unsubscribe token; integration tests for the whole pipeline with the fake provider (approval, exclusion at send time, idempotency under duplicate jobs, retries, ambiguous failure, rate limit, unsubscribe between queue and send), the assistant with the fake model (a draft that invents a claim, a restricted claim, an injection), permissions and audit coverage for every write route, an OpenAPI contract test, screen tests, and scenario tests for E and F. The SES adapter is tested against a recorded-request fake `fetch` (signing, headers, error mapping), never a real endpoint.

**Rationale**: constitution XVII and the spec's success criteria.

## R-25 Hypotheses held as configuration

Each is stored with a version and the status `hypothesis`: the example themes, the signal-cluster size of three, the high-value rule, the approval-rule version, the rate limits, the recipient cap, the personalisation patterns, the restricted-claim suggestion text, the jurisdiction policy version 1, the role mapping, and the model cost cap.
