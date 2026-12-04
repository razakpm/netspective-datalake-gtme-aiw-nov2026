# Data Model: Intent Assessment and Next Best Action

**Feature**: 011-intent-next-best-action | **Date**: 2026-12-04

Persistence is the interim SQLite adapter behind `Tx` (ADR-015); one migration, `0033_intent.sql`. Identifiers are text (uuid v7); times are ISO-8601 UTC text. Every column is registered in `COLUMN_CLASSIFICATION` (everything here is system or operational metadata: identifiers, codes, references, short rationales; no contact address, reply text or form text is copied). All versions are kept with no deletion (clarified 2026-12-04); append-only tables refuse UPDATE and DELETE by trigger, and where only some columns may change a trigger fixes the rest.

## Tables

| Table | Columns | Rules |
|---|---|---|
| `intent_assessment` | `id` PK; `account_id` FK; `version_no` int ≥ 1; `dimensions_json` not null (the 18 dimensions of FR-001, each `{value, status, refs[]}`, validated by `IntentAssessmentSchema`); `confidence` in (`low`,`medium`,`high`); `buying_stage` in (`not_a_target`,`no_signal`,`problem_suspected`,`problem_confirmed`,`engaged`,`qualifying`,`scoping`,`deferred`); `score` int 0–100 (secondary); `rationale` not null (≤ 600); `rules_version` not null; `inputs_hash` not null; `trigger` in (`event`,`nightly`,`request`,`go_live`); `created_at`; **unique** (`account_id`,`version_no`) | Append-only. The latest version is the account's current assessment. |
| `next_best_action` | `id` PK; `account_id` FK; `assessment_id` FK; `action` (one of the 15 codes below); `target_kind` in (`account`,`contact`,`stakeholder_role`); `target_id` not null; `reason` not null (≤ 600); `why_json` not null (`{this, now, person, wouldChange}`, each ≤ 300); `evidence_refs_json` not null (≥ 1 ref); `contradicting_refs_json` not null (the assessment's contradictory evidence references, copied at proposal; may be `[]`; constitution I); `urgency` in (`low`,`normal`,`high`); `confidence` in (`low`,`medium`,`high`); `owner_role` not null; `approval` in (`none`,`decide`,`approve`); `review_at` not null; `alternatives_json` not null (≤ 2 allowed actions with a reason each); `allowed_json` not null (every action: `allowed` or `{removed, rule, facts}`); `assisted` int 0/1; `ai_invocation_id` FK null; `model` null; `prompt_version` null; `fallback_reason` null (why the assistant's output was not used); `state` in (`open`,`snoozed`,`accepted`,`rejected`,`superseded`,`expired`); `snoozed_until` null; `superseded_by` FK null; `superseded_reason` null in (`capacity`,`suppression`,`icp`,`confidence`,`qualification`,`inputs_changed`,`snooze_ended`) (an expired action is not superseded: it moves to `expired` and its `superseded_by` stays null); `no_longer_allowed_rule` null; `inputs_changed_at` null (set on an accepted action when a later assessment's `inputs_hash` differs; FR-026); `rules_version` not null; `created_at`; `updated_at` | One open-or-snoozed action per account: **partial unique** index on `account_id` WHERE `state IN ('open','snoozed')`. Check: `json_array_length(evidence_refs_json) >= 1`; `assisted = 1` implies `ai_invocation_id` and `model`. Only `state`, `snoozed_until`, `superseded_by`, `superseded_reason`, `no_longer_allowed_rule`, `inputs_changed_at` and `updated_at` may change (trigger); a state in (`accepted`,`rejected`,`superseded`,`expired`) is final except for `no_longer_allowed_rule` and `inputs_changed_at` on an accepted action. |
| `nba_decision` | `id` PK; `action_id` FK; `decision` in (`accept`,`reject`,`snooze`); `reason_code` null in (`wrong_timing`,`wrong_person`,`evidence_wrong`,`already_in_hand`,`not_a_fit`,`other`); `notes` null (≤ 300, PHI-guarded); `owner_user_id` null; `owner_role` null (the action's owner role, recorded on accept); `due_on` null; `snoozed_until` null; `decided_by` not null; `decided_at` | Append-only. Check: `reject` needs `reason_code`; `snooze` needs `snoozed_until`; `accept` needs `owner_user_id` or the action's owner role. |
| `intent_cursor` | `name` PK; `last_occurred_at`; `last_event_id`; `updated_at` | The watcher's position in the outbox (one row, `outbox`). |
| `intent_pending` | `account_id` PK; `first_seen_at`; `last_seen_at`; `reasons_json` (event types seen) | Accounts waiting to be re-evaluated; deleted when evaluated. |

## Typed values (in `packages/domain/src/intent`)

- **Actions** (FR-009): `do_nothing`, `research_account`, `verify_icp`, `enrich_stakeholder`, `request_artifact`, `invite_offer_1`, `invite_offer_6`, `offer_offer_5`, `schedule_call`, `request_qualification_info`, `prepare_brief`, `prepare_paid_scope`, `alert_service_lead`, `suppress_contact`, `disqualify_or_defer`. Each with its approval requirement and default owner role (research R-07).
- **Dimensions** (FR-001): `icp_fit`, `problem_category`, `external_evidence`, `first_party_engagement`, `buyer_confirmed_pain`, `owner`, `champion`, `economic_buyer`, `urgency`, `funding`, `capability`, `offer_fit`, `delivery_capacity`, `supporting_evidence`, `contradictory_evidence`, `buying_stage`, `confidence`, `rationale`.
- **Evidence status** (constitution II): `buyer_confirmed`, `observed`, `derived_interpretation`, `ai_hypothesis`, `unverified_assumption`, `contradictory`, `unknown`.
- **Reference kinds**: `account` (added in implementation: the evidence for "research account" when nothing else is recorded), `signal`, `hypothesis`, `icp_assessment`, `qualification_fact`, `evaluation`, `workshop`, `engagement_event`, `offer`, `capacity`, `recommendation`, `suppression`, `extract`.
- **Rule set** `intent-rules-1` (`rules.json`, labelled hypotheses): the confidence thresholds, the stage order, the allowed-action rules, the fallback order, urgency conditions and review days (3/14/30), the reject cooldown (30 days), the snooze limit (30 days), the score table, the watcher batching (10 s).

## State transitions

```text
next_best_action:
  open ──accept──▶ accepted (final; may gain no_longer_allowed_rule)
  open ──reject──▶ rejected (final)
  open ──snooze──▶ snoozed ──(date passes, nightly)──▶ superseded by a new evaluation, or open again if unchanged
  open|snoozed ──re-evaluation with a different choice──▶ superseded (final)
  open ──review date passes (nightly)──▶ expired (final) ──▶ a new evaluation
```

## Events (identifiers and codes only; strict schemas in `packages/domain/src/events/feature011.ts`)

| Event | Payload |
|---|---|
| `intent.assessed` | `assessment_id`, `account_id`, `confidence`, `buying_stage` |
| `nba.proposed` | `action_id`, `account_id`, `action`, `assisted`, `supersedes` (nullable) |
| `nba.decided` | `action_id`, `account_id`, `action`, `decision`, `reason_code` (nullable) |
| `nba.expired` | `action_id`, `account_id` |
| `nba.flagged` | `action_id`, `account_id`, `rule` (a removal rule id, or `inputs_changed`) |

## Permissions (added to `packages/domain/src/rbac/permissions.ts`; role mapping a hypothesis, open question #60)

| Permission | Roles | Restricted |
|---|---|---|
| `intent.read` | every reader role (in `READERS`) | no |
| `intent.decide` | GTM operator, research analyst, sales and service lead, administrator | no |
| `intent.approve` | sales and service lead, administrator | yes (`.approve`) |

## Relationships

- An account has many assessment versions and many actions; at most one action is open or snoozed.
- An action belongs to one assessment; it may be superseded by one later action.
- An action has zero or more decisions (snooze, then accept or reject).
- References in dimensions and actions point to records owned by features 002 to 010 by kind and id (no foreign keys across modules).

## Implementation notes (2026-12-04)

- `nba_decision.owner_role` was added: an accept records the action's owner role beside the owner user and due date (the CHECK accepts either).
- `next_best_action.superseded_by` is a deferred foreign key, so the earlier action points at its replacement inside the same transaction.
- `intent_cursor` is seeded at the start of the outbox (`outbox`); the nightly run adds a `no_show` row for workshop no-shows (no event exists for them).
- `intent_assessment.dimensions_json` holds the 18 dimensions; each `value` is at most 200 characters, so the `rationale` dimension carries the first 200 characters and the full rationale (at most 600) is in `rationale`.
- `intent_pending.reasons_json` may hold `request` (queued by `POST /intent/evaluations`, evaluated with trigger `request`) and `capacity_check` (the watcher's capacity check; it never extends a batch).
- The reference kind `account` was added (see Typed values).

