# Data Model: Content and Communication

Persistence is the interim SQLite adapter behind `Tx` (ADR-015); migrations `0027_content.sql`, `0028_campaigns.sql` and `0029_email_delivery.sql`. Identifiers are text (uuid v7). Times are ISO-8601 UTC text; send windows and rate limits use the business time zone. Every column is registered in `COLUMN_CLASSIFICATION` (names, addresses, subjects and bodies are business contact or confidential commercial data; nothing is PHI). **Append-only** tables have triggers that refuse UPDATE and DELETE; where only some columns may change, a trigger fixes the rest. **No column holds a price, fee, amount, budget figure, password or secret**, and no table stores a credential; a test lists every column of the three migrations and fails on those words. An email address is held only on the existing `contact` row; a message stores the recipient by `campaign_recipient_id`, and the provider call reads the address at send time.

## Content (`0027_content.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `account` (existing) | adds `country` null (two letters, ISO 3166-1 alpha-2, upper case) | The jurisdiction rule reads only this column. Registered in `COLUMN_CLASSIFICATION`. |
| `content_opportunity` | `id` PK; `icp_key` not null; `persona_key` not null; `offer_id` FK `engagement_offer` not null; `substantive_point` not null, max 500; `theme_key` null; `status` in (`idea`,`drafting`,`in_review`,`approved`,`retired`); `lock_no` int >= 1; `created_by`; `created_at`; `updated_at` | The ICP, persona, offer and creator are fixed by trigger; `retired` is final (trigger). |
| `content_opportunity_source` | `id` PK; `opportunity_id` FK; `kind` in (`hypothesis`,`signal`,`evidence`); `ref_id` not null; `role` in (`supporting`,`contradicting`); `added_by`; `added_at`; unique (`opportunity_id`,`kind`,`ref_id`) | Append-only. At least one supporting `hypothesis`, or at least three supporting `signal`, is checked by the service before the opportunity is created. |
| `content_opportunity_history` | `id` PK; `opportunity_id` FK; `from_status` null; `to_status`; `reason` null, max 300; `changed_by`; `changed_at` | Append-only. A reason is required for `retired`. |
| `content_asset` | `id` PK; `opportunity_id` FK; `title` not null, max 120; `current_version_no` int >= 1; `lock_no` int >= 1; `created_by`; `created_at`; `updated_at` | The head. `opportunity_id` and `created_by` are fixed by trigger. |
| `content_asset_version` | `id` PK; `asset_id` FK; `version_no` int >= 1; `core_json`, `persona_json`, `account_json` not null (valid JSON, statements, see below); `text_hash` not null; `source` in (`human`,`assistant`); `ai_invocation_id` FK null; `model` null; `prompt_version` null; `schema_version` null; `change_reason` null (3 to 300; required when `version_no` > 1); `created_by`; `created_at`; unique (`asset_id`,`version_no`) | Append-only. Check: `source = 'assistant'` implies `ai_invocation_id` and `model` are set. |
| `content_claim_link` | `version_id` FK; `statement_ref` not null; `claim_id` not null; `claim_version_no` int >= 1; PK (`version_id`,`statement_ref`) | Append-only. Index on `claim_id`: the answer to "which content relies on this claim". |
| `content_review` | `id` PK; `version_id` FK; `decision` in (`approved`,`rejected`); `findings_json` not null; `phrase_list_version` int; `reason` null (3 to 300); `reviewer_id`; `author_id`; `reviewed_at`; check `reviewer_id <> author_id` | Append-only. `rejected` needs a reason (check); `approved` is accepted by the service only when the findings hold no blocking item. |

## Campaigns, recipients, messages and approvals (`0028_campaigns.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `campaign` | `id` PK; `name` not null, max 120; `icp_key` not null; `offer_id` FK; `asset_id` FK; `content_version_no` int >= 1; `hypothesis_id` null; `kind` in (`first_time`,`repeat`); `approval_reasons_json` not null; `state` in (`draft`,`awaiting_approval`,`approved`,`sending`,`completed`,`cancelled`); `lock_no` int >= 1; `created_by`; `created_at`; `updated_at` | `kind`, the ICP, offer, asset, content version and creator are fixed by trigger. `completed` and `cancelled` are final. |
| `campaign_history` | `id` PK; `campaign_id` FK; `from_state` null; `to_state`; `reason` null (3 to 300); `changed_by`; `changed_at` | Append-only. |
| `campaign_recipient` | `id` PK; `campaign_id` FK; `account_id` FK; `contact_id` FK; `state` in (`included`,`excluded`,`skipped`,`sent`,`failed`,`unconfirmed`); `rationale_json` not null; `rationale_rule_version` not null; `eligibility_snapshot_json` not null; `eligibility_rule_version` not null; `exclusion_codes_json` not null; `uses_uncertain_hypothesis` int 0 or 1; `removed_at` null (implementation: a removed recipient is kept, marked); `created_by`; `created_at`; unique (`campaign_id`,`contact_id`) | Only `state`, `removed_at` and the latest build snapshot change after creation (trigger). The rationale and the build snapshot never change. |
| `eligibility_check` | `id` PK; `campaign_recipient_id` FK; `phase` in (`build`,`send`); `eligible` int 0 or 1; `reasons_json` not null; `checks_json` not null; `rule_version` not null; `checked_at` | Append-only. Every send-time check is one row, including the ones that skip. |
| `message` | `id` PK; `campaign_recipient_id` FK; `message_version` int >= 1; `content_asset_id` FK; `content_version_no` int >= 1; `sender_identity_id` FK; `subject` not null, max 200; `html` not null; `text` not null; `personal_json` not null; `headers_json` not null; `text_hash` not null; `findings_json` not null; `approval_reasons_json` not null; `author_id` not null (implementation: the author of the personal lines, so they cannot approve); `state` in (`draft`,`blocked`,`awaiting_approval`,`approved`,`queued`,`sending`,`sent`,`skipped`,`failed`,`unconfirmed`,`superseded`); `skip_code` null; `provider` null; `provider_message_id` null; `attempts` int >= 0; `retry_after` null; `queued_at` null; `sent_at` null; `created_by`; `created_at`; `updated_at`; **unique** (`campaign_recipient_id`,`message_version`) | The content columns are fixed by trigger; only `state`, `skip_code`, the provider columns, `attempts`, `retry_after` and the timestamps change. `provider_message_id` is unique when set. A new message version is a new row; earlier rows become `superseded`. The headers hold `List-Unsubscribe` and `List-Unsubscribe-Post`, never an address. |
| `message_approval` | `id` PK; `campaign_id` FK; `decision` in (`approve`,`reject`); `approver_id` not null; `author_id` not null; `reasons_json` not null; `rule_version` not null; `content_asset_id`; `content_version_no`; `claims_json` not null; `reason` null (3 to 300); `decided_at`; check `approver_id <> author_id`; check `decision <> 'reject' OR reason IS NOT NULL` | Append-only. The author is the campaign's creator and the author of the content version and personalisation. |
| `message_approval_message` | `approval_id` FK; `message_id` FK; `text_hash` not null; PK (`approval_id`,`message_id`) | Append-only. A message needing approval may send only with a link to an `approve` row whose `text_hash` equals its own. |

## Delivery, unsubscribe, identity and policy (`0029_email_delivery.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `send_attempt` | `id` PK; `message_id` FK; `attempt_no` int >= 1; `outcome` in (`sent`,`retryable`,`permanent`,`ambiguous`); `provider` not null; `recipient_domain` not null (implementation: for the per-domain rate limit, without storing the address); `provider_message_id` null; `error_code` null; `started_at`; `finished_at`; unique (`message_id`,`attempt_no`) | Append-only. The rate allowance counts these rows. |
| `delivery_event` | `id` PK; `message_id` FK; `provider` not null; `provider_event_id` not null; `kind` in (`delivered`,`deferred`,`bounced_hard`,`bounced_soft`,`complained`,`rejected`); `code` null; `occurred_at`; `recorded_at`; **unique** (`provider`,`provider_event_id`) | Append-only. Deduplicated on the provider's event id. |
| `unsubscribe_token` | `id` PK; `campaign_recipient_id` FK **unique**; `token_hash` not null **unique**; `issued_at`; `used_at` null; `used_via` null in (`link`,`one_click`) | One token per recipient and campaign, reused by every message version. `used_at` and `used_via` are set once (trigger). The token itself is never stored. |
| `email_optout` | `id` PK; `contact_id` FK; `email_hash` not null; `kind` in (`unsubscribe`,`hard_bounce`,`complaint`); `source` in (`link`,`one_click`,`provider_event`); `message_id` null; `recorded_at` | Append-only. Eligibility reads this table for the `unsubscribed`, `hard_bounce` and `complaint` reasons; every row is written in the same transaction as a feature 002 suppression record. |
| `sender_identity` | `id` PK; `version_no` int >= 1 unique; `from_name` not null, max 120; `sending_subdomain` not null; `reply_to` not null; `postal_address` not null, max 300; `created_by`; `created_at` | Append-only. The active identity is the highest version. The domain must be a subdomain of an organisation domain (service rule). |
| `sender_identity_check` | `id` PK; `identity_id` FK; `verified` int 0 or 1; `dkim_verified` int 0 or 1; `provider` not null; `checked_by`; `checked_at` | Append-only. The latest row for the active identity decides whether it can send. |
| `email_compliance_policy` | `id` PK; `version_no` int >= 1 **unique**; `covered_jurisdictions_json` not null; `rules_json` not null; `rationale` not null (10 to 500); `status` in (`proposed`,`approved`); `proposed_by`; `proposed_at`; `approved_by` null; `approved_at` null | Same pattern as 008's `sql_rule`: `approved` implies `approved_by <> proposed_by` and the columns fixed. Version 1 is seeded: `["US"]`, proposed by `system`, approved by `system:seed`. |

## Typed values (validated in `packages/domain/src/content` and `.../campaigns`)

- **Statement** (inside `core_json`, `persona_json`, `account_json`): `{ id, kind: "substantive" | "fact" | "framing" | "question" | "cta", text (1 to 600), claimId?, claimVersionNo?, inputs?: [{ kind: "role" | "public_fact" | "recipient_provided", ref }] }`. `fact` needs `claimId`; a `persona` or `account` statement needs at least one `inputs` entry. A part holds at most 20 statements.
- **Rationale** (`rationale_json`): `{ person: Part, offer: Part, now: Part, wouldChange: Part }`, each `Part = { text, evidenceRefs[], contradictingRefs[] }`, plus the ids and dates read.
- **Eligibility snapshot**: `{ ruleVersion, eligible, reasons[], checks: [{ rule, result, fact, recordedOn }] }`.
- **Approval reasons**: a list of `first_time_campaign`, `high_value_personalised`, `case_study_evidence`, `uncertain_hypothesis`.
- **Ineligibility reasons** (ordered): `account_suppressed`, `contact_suppressed`, `unsubscribed`, `permission_refused`, `account_excluded`, `fit_not_priority`, `personal_email`, `contact_erased`, `hard_bounce`, `complaint`, `jurisdiction_not_covered`.
- **Content finding codes**: `restricted_claim_uncovered`, `fact_unsupported`, `claim_not_usable`, `no_substantive_before_cta`, `cta_offer_unavailable`, `tracked_behaviour`, `private_inference`, `hypothesis_as_statement`, `personalisation_no_input`, `phi_guard`, `price_stated`.
- **Message finding codes**: `address_missing`, `unsubscribe_link_missing`, `unsubscribe_headers_missing`, `from_domain_mismatch`, `reply_to_mismatch`, `hidden_text`, `link_cloaked`, `subject_deceptive`, `randomised_wording`, `too_many_links`, plus the content finding codes.

## State transitions

- **Opportunity**: `idea` to `drafting` to `in_review` to `approved`; any state to `retired` (final); `in_review` back to `drafting`.
- **Content version**: has no state of its own; its latest `content_review` row says approved or rejected, and a later claim change makes an approval stop counting (read time).
- **Campaign**: `draft` to `awaiting_approval` (or straight to `approved` when no message needs approval) to `approved` to `sending` to `completed`; `awaiting_approval` back to `draft` on rejection; any state before `sending` to `cancelled`.
- **Recipient**: `included` or `excluded` at build (re-evaluated until approval); `included` to `sent`, `skipped`, `failed` or `unconfirmed` by the send job.
- **Message**: `draft` or `blocked`, then `awaiting_approval` or `approved`; `approved` to `queued` to `sending` to `sent`, `failed` or `unconfirmed`; `queued` to `skipped` on a failed pre-send check; a retryable failure returns `sending` to `queued` with `retry_after` set and never ends in `failed`; a permanent failure ends in `failed`; a change makes the row `superseded` and creates a new version.

## Events (identifiers only, strict schemas in `packages/domain/src/events/feature009.ts`)

| Type | Payload |
|---|---|
| `content.approved` | `content_asset_id`, `version_no`, `opportunity_id` |
| `campaign.approved` | `campaign_id`, `approval_id` |
| `message.queued` | `message_id`, `campaign_id` |
| `message.sent` | `message_id`, `campaign_id`, `provider` |
| `message.skipped` | `message_id`, `campaign_id`, `reason` |
| `contact.unsubscribed` | `contact_id`, `kind` |

No address, name, subject, text or amount appears in any event.

## Permissions (added to `packages/domain/src/rbac/permissions.ts`)

`content.read`, `content.edit`, `content.approve` (restricted), `campaigns.read`, `campaigns.edit`, `campaigns.approve` (restricted), `campaigns.send`, `email.settings.manage`, `email.settings.approve` (restricted). Mapping in research R-18.

## Seed

`email_compliance_policy` version 1 (R-17). The example themes, the personalisation patterns, the eligibility and approval rule versions and the rate limits are constants or configuration in the domain package and `config`, labelled hypotheses. No price is seeded.

## Implementation notes (2026-12-03)

- Three columns were added during implementation: `campaign_recipient.removed_at`, `message.author_id`, `send_attempt.recipient_domain` (above).
- An excluded recipient is stored with empty rationale parts: a reason is required only for an included recipient.
- `contact_suppressed` is not reported when the contact has an email opt-out, because the opt-out writes the suppression itself; it is reported once, as the opt-out.
- The internal case-study evidence class is read as a claim whose effective class is `customer_identity`.
- A message's personal lines default to the content version's persona and account statements; `editMessagePersonalisation` replaces them for one recipient.
