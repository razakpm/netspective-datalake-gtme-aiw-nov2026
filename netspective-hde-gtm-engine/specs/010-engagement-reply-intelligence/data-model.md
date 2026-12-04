# Data Model: Engagement and Reply Intelligence

Persistence is the interim SQLite adapter behind `Tx` (ADR-015); migrations `0030_webhooks.sql`, `0031_engagement_events.sql` and `0032_replies.sql`. Identifiers are text (uuid v7). Times are ISO-8601 UTC text. Every column is registered in `COLUMN_CLASSIFICATION` (reply text and quotes are business contact data; raw webhook bodies are sensitive operational metadata; nothing is PHI: a delivery or reply the guard blocks keeps no body). **Append-only** tables refuse UPDATE and DELETE by trigger; where only some columns may change, a trigger fixes the rest. No column holds a secret (secrets are referenced by the name of an environment variable), a price or an amount; no email address is copied except the sender address of an inbound reply, which is needed to suppress or answer it, held as a keyed hash plus the address (business contact data, removed with the body at retention).

## Webhooks (`0030_webhooks.sql`, the feature 001 design)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `webhook_source` | `id` PK; `key` not null unique (lower-case, `[a-z0-9-]{3,40}`); `source_type` in (`ses_events`,`ses_inbound`,`generic_events`,`generic_inbound`); `verification_mode` in (`hmac_sha256`,`sns`); `secret_ref` null; `previous_secret_ref` null; `previous_secret_until` null; `sns_topic_arns_json` null; `window_seconds` int > 0; `max_body_bytes` int > 0; `enabled` int 0/1; `created_by`; `created_at`; `updated_at` | `hmac_sha256` needs `secret_ref`; `sns` needs at least one topic ARN (check). Secret values are never stored. |
| `webhook_event` | `id` PK; `source_id` FK; `delivery_id` not null; `received_at`; `verification` in (`verified`,`failed`,`not_verifiable`,`blocked_phi`,`oversized`); `failure_code` null; `processing` in (`pending`,`processed`,`unmatched`,`ignored`,`failed`); `duplicate_count` int ≥ 0; `raw_headers_json` null; `raw_body` null; `body_removed_at` null; `processed_at` null; `kind` null (the normalised kind); `subscription_url_host` null; **unique** (`source_id`,`delivery_id`) | Raw headers and body are null when `blocked_phi` or `oversized`, and removed at retention. Only `processing`, `duplicate_count`, `processed_at`, `kind`, `body_removed_at` and the removal of the raw columns may change (trigger). A `failed` verification is never processed (check: `verification = 'verified' OR processing IN ('pending','ignored')` and the service sets `ignored`). |
| `sns_subscription` | `id` PK; `source_id` FK; `topic_arn` not null; `webhook_event_id` FK; `status` in (`pending`,`confirmed`,`refused`); `decided_by` null; `decided_at` null | A pending confirmation an administrator confirms or refuses. |

## Engagement events (`0031_engagement_events.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `engagement_event` | `id` PK; `account_id` FK; `contact_id` FK null; `category` in (`external_signal`,`first_party_digital`,`human_confirmed_discovery`,`internal_delivery_capacity`); `kind` not null (from the weights table); `strength` int 0 to 100; `reliable` int 0/1; `weights_version` not null; `source_type` in (`outbox`,`webhook`,`reply`); `source_ref` not null; `occurred_at`; `recorded_at`; **unique** (`source_type`,`source_ref`,`kind`) | Append-only. Index (`account_id`,`occurred_at`) and (`contact_id`,`occurred_at`). |
| `engagement_projection_cursor` | `name` PK; `last_occurred_at`; `last_event_id`; `updated_at` | The projector's position in the outbox; one row. |
| `message` (existing, 009) | adds `thread_ref` null | The `Message-ID` header value the provider used; set once (trigger). Index on `thread_ref`. |
| `email_optout` (existing, 009) | `source` gains `reply`; `contact_id` becomes nullable | Rebuilt forward-only (copy rows, recreate triggers), the only way to widen a CHECK in SQLite. `contact_id` is null when a reply's opt-out comes from an address that is not a contact: the address is still suppressed, and no contact event is written (implementation note, US2). |

## Replies (`0032_replies.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `inbound_reply` | `id` PK; `webhook_event_id` FK unique; `message_id` FK null; `account_id` FK null; `contact_id` FK null; `match_method` in (`thread`,`address`,`manual`,`none`); `from_address` null; `from_hash` not null; `from_other_address` int 0/1; `subject` null (max 300); `new_text` null; `full_text` null; `attachments` int ≥ 0; `auto_submitted` int 0/1; `hold` in (`none`,`held_phi`,`oversized`); `unsubscribe_rule` in (`matched`,`not_matched`); `unsubscribe_rule_id` null; `unsubscribe_rule_version` not null; `read_at` null; `linked_by` null; `received_at`; `body_removed_at` null | Text columns are null when held, and removed at retention. Only the match columns (for a manual link), `read_at`, `body_removed_at` and the removal of text may change (trigger). |
| `reply_analysis` | `id` PK; `reply_id` FK; `source` in (`assistant`,`operator`); `category` in (`interested`,`question`,`not_now`,`wrong_person`,`not_interested`,`unsubscribe_request`,`out_of_office`,`auto_reply`,`other`); `confidence` null in (`low`,`medium`,`high`); `rationale` null (max 300); `injection_suspected` int 0/1; `ai_invocation_id` FK null; `model` null; `prompt_version` null; `dropped_extracts` int ≥ 0; `set_by` null; `created_at` | Append-only. The latest `operator` row, else the latest `assistant` row, is the reply's category. `source = 'assistant'` implies `ai_invocation_id` and `model` (check). |
| `reply_extract` | `id` PK; `analysis_id` FK; `reply_id` FK; `kind` in (`problem`,`impact`,`owner`,`champion`,`economic_buyer`,`timing`,`funding`,`referral`,`next_step`); `text` not null (max 300); `quote` not null (max 300); `status` in (`suggested`,`confirmed`,`rejected`); `confirmed_text` null (max 300); `signal_id` FK null; `decided_by` null; `decided_at` null; `reason` null (max 300) | Only the decision columns change, once, from `suggested` (trigger). `confirmed` implies `signal_id` (check). |
| `optout_review` | `id` PK; `reply_id` FK unique; `status` in (`pending`,`confirmed`,`dismissed`); `decided_by` null; `decided_at` null | Raised when the assistant says "unsubscribe request" and the rule did not fire. |
| `reply_draft` | `id` PK; `reply_id` FK; `current_version_no` int ≥ 1; `state` in (`draft`,`blocked`,`approved`,`sending`,`sent`,`failed`,`unconfirmed`,`cancelled`); `lock_no` int ≥ 1; `created_by`; `created_at`; `updated_at` | One open draft per reply (partial unique on `reply_id` where state not in (`sent`,`cancelled`)). |
| `reply_draft_version` | `id` PK; `draft_id` FK; `version_no` int ≥ 1; `statements_json` not null; `text_hash` not null; `findings_json` not null; `source` in (`human`,`assistant`); `ai_invocation_id` null; `model` null; `created_by`; `created_at`; unique (`draft_id`,`version_no`) | Append-only. |
| `reply_approval` | `id` PK; `draft_id` FK; `version_no` int ≥ 1; `text_hash` not null; `approver_id` not null; `approved_at`; unique (`draft_id`,`version_no`) | Append-only. Covers one exact version. |
| `reply_send` | `id` PK; `draft_id` FK; `version_no` int ≥ 1; `attempt_no` int ≥ 1; `outcome` in (`sent`,`retryable`,`permanent`,`ambiguous`); `provider` not null; `provider_message_id` null; `thread_ref` null; `error_code` null; `started_at`; `finished_at`; unique (`draft_id`,`version_no`,`attempt_no`) | Append-only. |

## Typed values (validated in `packages/domain/src/engagement`, `.../replies`, `.../webhooks`)

- **Weights**: `{ version, kinds: { [kind]: { category, strength (0 to 100), reliable } } }` (R-14).
- **Unsubscribe rules**: `{ version, positive: [pattern], negative: [pattern] }` (R-09).
- **MIME result**: `{ from, to[], subject, messageId, inReplyTo, references[], autoSubmitted, text, html, attachments }` (R-06).
- **Draft statement**: feature 009's statement (`substantive`, `fact`, `framing`, `question`, `cta`), with claim ids for facts.

## State transitions

- **Webhook event**: `pending` → `processed` | `unmatched` | `failed` (a processing error, retried by the job); `unmatched` → `processed` on rematch. A failed verification is stored `ignored` and never moves.
- **Reply**: arrives with a hold, a match and the rule result; is read; may be linked by hand while unmatched.
- **Extract**: `suggested` → `confirmed` (signal created) | `rejected`; final.
- **Opt-out review**: `pending` → `confirmed` (opt-out applied) | `dismissed`.
- **Draft**: `draft` or `blocked` (by findings) → `approved` (an approval covers the current version) → `sending` → `sent` | `failed` | `unconfirmed`; any edit creates a new version and returns `approved` to `draft` or `blocked`; `retryable` returns `sending` to `approved` with a retry time; `cancelled` from any state before `sending`.

## Events (identifiers only, strict schemas in `packages/domain/src/events/feature010.ts`)

| Type | Payload |
|---|---|
| `engagement.recorded` | `engagement_event_id`, `account_id`, `kind`, `category` |
| `message.replied` | `reply_id`, `message_id` (nullable), `account_id` (nullable) |
| `message.unsubscribed` | `contact_id`, `source` (`provider`, `reply_rule`, `reply_confirmed`) |
| `reply.classified` | `reply_id`, `category`, `by` (`assistant`, `operator`) |
| `reply.sent` | `reply_id`, `draft_id` |
| `buyer_statement.confirmed` | `extract_id`, `signal_id` |

## Permissions (added to `packages/domain/src/rbac/permissions.ts`)

`engagement.read`, `replies.read`, `replies.triage`, `replies.approve` (restricted), `buyer_statements.confirm`, `webhooks.manage` (restricted). Mapping in research R-17.

## Seed

Two webhook sources, disabled until configured: `ses-events` (`ses_events`, `sns`) and `ses-inbound` (`ses_inbound`, `sns`); the signal type `buyer_reply_statement` (category I, first-party). The weights and unsubscribe rules are versioned data in the domain package, labelled hypotheses.

## Implementation notes (deviations recorded during `/speckit-implement`)

- **Oversized inbound replies** (US2): `webhook_event` keeps no content for `oversized`, so an inbound delivery above the limit is verified on the full body at intake and handled there: one `oversized` metadata row (`processing` = `ignored`, `kind` = `replied`, real delivery id so copies are duplicates), and an `inbound_reply` with `hold` = `oversized`, no text, and the opt-out rule run on the decoded message cut to the size limit. A failed verification keeps `oversized` metadata with the failure code and answers 401.
- **Held replies** (US2): the PHI check on the decoded subject and text runs in inbound processing now (not stubbed until US3). A held reply also removes the raw copy of its delivery (`raw_body`, `raw_headers_json` set null, `body_removed_at` set), because an SES delivery carries the message Base64-encoded where the intake check cannot see it.
- **Inbound processing status**: a stored inbound delivery is always marked `processed` (an unmatched reply waits in the reply's own unmatched view, not as an unmatched delivery); an undecodable one is `ignored`.
- **Reply from an unknown sender address**: `from_hash` is `unknown-sender` when the message has no readable From address; no opt-out or address match is attempted.
- **`inbound_reply.message_id_header`** (added, text ≤ 998, fixed at intake): the reply's own `Message-ID`, used for `In-Reply-To` and `References` when answering it. Retention keeps it (it identifies a message, not a person).
- **Retention** removes `subject`, `from_address`, `new_text` and `full_text` of a reply (the sender address with the body, as the introduction says) and the raw headers and body of a delivery.
- **`reply_draft.retry_after`** (added): when a retryable send error lets the next attempt run (the `reply.send` job, at most three attempts).
- **`webhook_source` CHECKs** on a secret or topics apply only while the source is enabled; the generic (fake) sources use provider name `fake` when matching provider message ids.
- **Draft `refusal`** in the contract is always null: a send refusal is returned as the error's codes (`contact_not_contactable` followed by the eligibility reasons) and audited, not stored on the draft.
- A reply draft's statements take no `inputs` (a reply answers what the person wrote; personal lines from features 002 to 006 do not apply); the content checks drop `no_substantive_before_cta` for replies.
- The composition file is `apps/api/src/replies-stack.ts` (feature 006 already owns `engagement-stack.ts`).
