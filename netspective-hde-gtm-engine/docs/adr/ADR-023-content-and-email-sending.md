# ADR-023: Claim-reviewed content, campaign approval and one email provider

**Status**: Proposed (feature 009)  **Date**: 2026-12-03

## Context

Feature 009 lets the team write content from validated problems, build campaigns for one offer, and send email through one provider. The risks are the ones the constitution names: stating a fact nobody can support (V), personalisation that reveals monitoring or private inference (XIV), sending without a person's approval (VIII), a model deciding who is eligible (IX), and a duplicate or unwanted email. Receiving provider webhooks belongs to feature 010.

## Decision

1. **A fact in content is an approved claim, word for word.** Content is three ordered parts of statements (`core`, `persona`, `account`). A `fact` statement carries a claim id and its text must equal the claim's; it is refused at save otherwise. Every version keeps claim links, so "which content relies on this claim" is one query, and a later claim withdrawal makes an approved version `approval_lapsed` on read.
2. **One deterministic check bundle** (`checkContent`) runs on every save and every read, whoever wrote the text: restricted claims (the feature 005 checker), unsupported facts, claim state, structure, personalisation, PHI guard and prices. A review needs `content.approve`, a person other than the author, and no blocking finding.
3. **Personalisation is patterns plus allowed inputs**, kept as versioned data (`personalisation-rules.json`, a hypothesis) and tested against a corpus. A personal line names the input it uses (role, public fact, what the recipient told us).
4. **Eligibility is one pure, ordered, versioned function, evaluated twice**: when a recipient is added or re-evaluated, and again by the send job just before the provider call. Every evaluation is stored. Nothing overrides a reason. Contacts who fail are kept as `excluded` with the rule and the date.
5. **Every included recipient has a stored reason** (why this person, offer and now, and what would change it), built from fixed templates over stored facts, never by a model, and never changed afterwards.
6. **Approval is a record over exact message versions.** Messages are rendered and checked before approval; the approval links each message with its text hash; the approver must not be the author of the campaign, the content version or the personal lines; any change is a new message version no approval covers. A new sender identity version or a lapsed content version voids the cover.
7. **Send idempotence has four layers**: one job per try (`{recipient}:{message version}:{attempts}`, plus the retry time for a held try), `UNIQUE (campaign_recipient_id, message_version)`, a compare-and-set `queued → sending`, and the stored provider message id.
8. **Three error classes.** `retryable` returns the message to the queue with a backoff and never ends in failure (after `EMAIL_MAX_ATTEMPTS` tries the campaign shows `provider_unavailable`); `permanent` fails the message; `ambiguous` (the request may have been sent) leaves it `unconfirmed` and is never retried.
9. **An opt-out writes two records in one transaction**: an `email_optout` row and a feature 002 suppression on the email hash, so routing (feature 006) and every campaign honour it at once and every contact sharing the address is covered. Unsubscribe links are signed tokens; only a hash is stored; a bad token gets the same generic page.
10. **Amazon SES is called by a hand-signed client** (SigV4 with `node:crypto` and `fetch`, tested against AWS's published vector): no SDK and no new dependency. The fake is the only sender in tests; Mailpit is development only and refused in production. Sending is off by default.
11. **`account.country`** (ISO 3166-1 alpha-2, nullable) is the only input to the jurisdiction rule; an account without one is not covered. The covered list is a versioned compliance policy approved by a second person; version 1 covers the US.
12. **The 009/010 boundary**: `DeliveryEvents.record` stores and applies delivery events here; feature 010 owns receiving and verifying webhooks and calls it.

## Consequences

- Nothing reaches a recipient without a stored reason, two eligibility checks and, where needed, an approval over the exact text.
- The approval rules, personalisation patterns, rate limits, recipient cap, signal-cluster size and country policy are hypotheses in configuration or data (open questions #57, #58).
- The interim SQLite job service serves the send pipeline (ADR-015); pg-boss replaces it with Postgres without changing the job keys.
- Without a running outbox dispatcher, queued messages are released by the recurring `email.release` tick (every minute); `wireCampaignEvents` releases them at once where a dispatcher runs.
