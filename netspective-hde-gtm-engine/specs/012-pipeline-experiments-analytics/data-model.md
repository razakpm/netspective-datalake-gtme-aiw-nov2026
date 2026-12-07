# Data Model: Pipeline, Experiments and Analytics

**Feature**: 012-pipeline-experiments-analytics | **Date**: 2026-12-04

Persistence is the interim SQLite adapter behind `Tx` (ADR-015), in one migration, `0034_pipeline_analytics.sql`.

**Conventions**

- Identifiers are text (uuid v7), and times are ISO-8601 UTC text.
- Every column is registered in `COLUMN_CLASSIFICATION`. Everything is system or operational metadata (identifiers, codes, references and short checked texts), except `opportunity_value.amount_minor` and `currency`, which are `confidential_commercial`.
- Nothing is deleted. Append-only tables refuse UPDATE and DELETE by trigger. Where only some columns may change, a trigger fixes the rest.
- Text limits are enforced by CHECK, and every free text passes the PHI guard and the restricted-phrase checker before it is written.

## Tables: `opportunities` module

| Table | Columns | Rules |
|---|---|---|
| `opportunity` | `id` PK<br>`account_id` FK<br>`stage` (one of the 16 stage codes below)<br>`state` in (`open`, `closed`)<br>`offer_key` null (the offer in play, the latest requested)<br>`paid_type_key` null<br>`owner_user_id` null<br>`previous_id` FK null (a re-engaged account's earlier opportunity)<br>`flags_json` not null (subset of `icp_excluded`, `trigger_corrected`)<br>`opened_by` (user id or `system`)<br>`created_at`, `updated_at`, `closed_at` null | One open opportunity per account: **partial unique** index on `account_id` WHERE `state = 'open'`. `state = 'closed'` ⇔ the stage is one of `won`, `lost`, `deferred`, `disqualified` ⇔ `closed_at` is set. A closed row is final. Only `stage`, `state`, `offer_key`, `paid_type_key`, `owner_user_id`, `flags_json`, `updated_at` and `closed_at` may change. |
| `opportunity_stage_history` | `id` PK<br>`opportunity_id` FK<br>`from_stage` null<br>`to_stage`<br>`mode` in (`auto`, `inferred`, `backfilled`, `manual`)<br>`actor_type` in (`human`, `system`)<br>`actor_id` null<br>`reason_code` null<br>`notes` null (≤ 300)<br>`source_event_id` null<br>`occurred_at`, `recorded_at` | Append-only. **Unique** (`opportunity_id`, `source_event_id`, `to_stage`). Check: `manual` ⇒ a human actor and a reason code; `auto`, `inferred` and `backfilled` ⇒ a system actor and a source event. |
| `opportunity_value` | `id` PK<br>`opportunity_id` FK<br>`amount_minor` int ≥ 0<br>`currency` (3 upper-case letters)<br>`evidence_kind` in (`qualification_evidence`, `buyer_statement`, `reply_extract`)<br>`evidence_id`<br>`note` null (≤ 300)<br>`recorded_by`, `recorded_at` | Append-only; the latest row is current. Readable only with `opportunities.value.read` (R-04). |
| `outcome` | `id` PK<br>`opportunity_id` FK<br>`result` in (`won`, `lost`, `deferred`, `disqualified`)<br>`reason_code` (per-result list, R-03)<br>`notes` null (≤ 300)<br>`offer_key` null<br>`paid_type_key` null<br>`hypotheses_json` not null (`[{hypothesisId, verdict}]`, verdict in `validated`, `rejected`)<br>`revisit_on` null<br>`corrects_id` FK null<br>`correction_reason` null<br>`recorded_by`, `recorded_at` | Append-only. Checks: `revisit_on` only for `deferred`; `corrects_id` ⇔ `correction_reason`. |
| `feedback` | `id` PK<br>`opportunity_id` FK null<br>`subject_kind` in (`offer`, `workshop`, `proposal`, `outcome`)<br>`subject_id`<br>`source` in (`buyer_statement`, `internal_observation`)<br>`evidence_status` in (`buyer_confirmed`, `observed`)<br>`summary` (1–500)<br>`evidence_refs_json` not null<br>`recorded_by`, `recorded_at` | Append-only. Check: `buyer_confirmed` ⇒ `source = 'buyer_statement'` and at least one reference. |
| `qualification_event` | `id` PK<br>`opportunity_id` FK<br>`qualification_id`<br>`item` (a fact key, `sql_result`, `outcome` or `scoping_call`)<br>`old_status` null<br>`new_status`<br>`source_kind`, `source_id`<br>`source_event_id` **unique**<br>`occurred_at` | Append-only. |
| `opportunity_cursor` | `name` PK<br>`last_occurred_at`<br>`last_event_id`<br>`go_live_at`<br>`updated_at` | One row, `outbox`. Events before `go_live_at` are written with mode `backfilled`. |
| `crm_link` | `opportunity_id` PK<br>`crm_ref`<br>`updated_at` | The only value taken from the CRM. |
| `crm_push` | `id` PK<br>`opportunity_id` FK<br>`change_id` **unique** (history, outcome or value row id)<br>`payload_json` (codes and names only)<br>`state` in (`pending`, `sent`, `failed`)<br>`attempts` int<br>`last_error` null (a code)<br>`next_attempt_at`, `created_at`, `updated_at` | Rows are created only when `CRM_PROVIDER` is not `none`. |

## Tables: `analytics` module

| Table | Columns | Rules |
|---|---|---|
| `experiment` | `id` PK<br>`key` unique<br>`name`<br>`hypothesis` (≤ 500)<br>`design_json` (phases with day ranges, contact and session targets, script placeholder; `ExperimentDesignSchema`)<br>`pass_bar_json` (`PassBarSchema`: criteria with key, threshold, status `hypothesis`)<br>`started_on` null<br>`ends_on` null<br>`state` in (`draft`, `running`, `awaiting_decision`, `decided`)<br>`version_no`<br>`created_by`, `created_at`, `updated_at` | `ends_on = started_on + 14 days` for the seed. Changes to `design_json`, `pass_bar_json` or `ends_on` after the contact phase starts need an `experiment_revision`, written in the same transaction (trigger checks `version_no` increments). |
| `experiment_revision` | `id` PK<br>`experiment_id` FK<br>`version_no`<br>`before_json`, `after_json`<br>`reason` (≥ 10, ≤ 300)<br>`revised_by`, `revised_at` | Append-only. |
| `experiment_cohort_member` | `id` PK<br>`experiment_id` FK<br>`account_id`<br>`contact_id` null<br>`added_by`, `added_at`<br>`removed_at` null<br>`removed_reason` null | **Unique** (`experiment_id`, `account_id`, `contact_id`). Contactability is computed at read time, never stored. |
| `experiment_observation` | `id` PK<br>`experiment_id` FK<br>`kind` in (`note`, `contact_attempt`)<br>`account_id` null<br>`contact_id` null<br>`channel` null in (`phone`, `meeting`, `other`)<br>`text` (≤ 500)<br>`observed_on`<br>`recorded_by`, `recorded_at` | Append-only. Labelled manual. |
| `experiment_decision` | `id` PK<br>`experiment_id` FK<br>`decision` in (`pass`, `fail`, `inconclusive`, `extend`)<br>`rationale` (10–1,000)<br>`fallback` null in (`prioritise_offer6_icp2`, `benchmark_or_program_scoping`)<br>`counts_json` (the evaluation at that moment)<br>`new_ends_on` null<br>`decided_by`, `decided_at` | Append-only. Check: `extend` ⇔ `new_ends_on`. A trigger refuses `pass` when `counts_json` has any criterion not `met` (defence in depth behind `canDecide`). |
| `analytics_fact` | `id` PK<br>`kind` (fact kinds, R-09)<br>`account_id`<br>`offer_key` null<br>`subject_id` null<br>`contact_id` null<br>`occurred_at`<br>`source_event_id`<br>`details_json` (codes only)<br>`ingested_at` | Append-only. **Unique** (`source_event_id`, `kind`, `subject_id`). Indexes: (`kind`, `occurred_at`), (`account_id`, `kind`). |
| `analytics_account` | `account_id` PK<br>`icp_key` null<br>`fit_status`<br>`updated_at` | Current fit for filtering. |
| `analytics_cursor` | `name` PK<br>`last_occurred_at`<br>`last_event_id`<br>`updated_at` | One row, `outbox`. `computed_at` in responses = `updated_at`. |
| `kpi_target` | `id` PK<br>`kpi_key`<br>`version_no`<br>`value` real<br>`status` in (`hypothesis`, `measured`, `replaced`)<br>`source` (≤ 100)<br>`note` null (≤ 300)<br>`reviewed_at`<br>`recorded_by`, `recorded_at` | Append-only. **Unique** (`kpi_key`, `version_no`). The latest version is current. |
| `saved_report` | `id` PK<br>`report_key`<br>`name` (≤ 100)<br>`owner_user_id` null (null = system)<br>`filters_json`<br>`created_at` | System rows never change. A person may delete nothing; copies are new rows. |

**Views** (in `0034`, over `analytics_fact` and `analytics_account` only):

- `v_funnel_offer1`
- `v_funnel_offer6`
- `v_funnel_offer5`
- `v_pipeline_stage`

Each yields one row per account per step, with the step's first `occurred_at`. The API applies the period, ICP and offer filters.

## Typed values (in `packages/domain/src/pipeline`, `.../experiments`, `.../analytics`)

- **Stages** (FR-001), in order:
  - open: `target_identified`, `researched`, `icp_matched`, `hypothesis_formed`, `engaged`, `offer_requested`, `session_booked`, `session_held`, `problem_validated`, `qualified`, `scoping`, `proposal`;
  - closing: `won`, `lost`, `deferred`, `disqualified`.
- **Stage mapping** `pipeline-stages-1`: the event-to-stage table (research R-02). It is a labelled hypothesis.
- **Reason lists**: per closing stage and for backward moves (research R-03). They are labelled hypotheses.
- **Pass-bar criteria**: `sessions_held`, `delay_and_owner`, `agree_to_scoping`, `funding_path`. Each has a threshold, the counting rule (research R-07) and the status `hypothesis`.
- **Criterion state**: `met`, `not_met`, `incomplete`.
- **KPI keys and fact kinds**: `analytics-kpis-1` (research R-09). They are labelled hypotheses.
- **Report keys**: the eight in research R-11.

## State transitions

```text
opportunity:
  (opened) target_identified … ──auto/inferred/manual forward──▶ … scoping ──manual──▶ proposal
  any open stage ──manual backward (reason)──▶ earlier open stage
  any open stage ──manual──▶ lost | deferred | disqualified (closed, final; records an outcome)
  proposal ──manual──▶ won (closed, final; records an outcome)
  closed ──(re-engage, person)──▶ new opportunity with previous_id

experiment:
  draft ──start──▶ running ──ends_on passes──▶ awaiting_decision
  running | awaiting_decision ──decision pass|fail|inconclusive──▶ decided
  running | awaiting_decision ──decision extend (new end date)──▶ running
```

## Events (identifiers and codes only; strict schemas in `packages/domain/src/events/feature012.ts`)

| Event | Payload |
|---|---|
| `opportunity.created` | `opportunity_id`, `account_id`, `previous_id` (nullable) |
| `opportunity.stage_changed` | `opportunity_id`, `account_id`, `from_stage`, `to_stage`, `mode`, `reason_code` (nullable) |
| `proposal.sent` | `opportunity_id`, `account_id`, `offer_key` (nullable), `paid_type_key` (nullable) |
| `outcome.recorded` | `outcome_id`, `opportunity_id`, `account_id`, `result`, `reason_code` |
| `experiment.decided` | `experiment_id`, `decision`, `fallback` (nullable) |
| `scoping_call.recorded` (feature 008 module) | `scoping_call_id`, `qualification_id`, `account_id` |
| `workshop.no_show` (feature 007 module) | `workshop_id`, `account_id` |

## Permissions (added to `packages/domain/src/rbac/permissions.ts`; role mapping a hypothesis, open question #61)

The role mapping is in research R-14. Four permissions are restricted:

- `opportunities.value.record`
- `experiments.decide`
- `analytics.targets.manage`
- `crm.manage`

## Relationships

- An account has many opportunities; at most one is open. An opportunity has:
  - many stage history entries;
  - many outcomes (one plus corrections);
  - many value versions;
  - many qualification events;
  - feedback.
- An experiment has many revisions, cohort members, observations and decisions.
- References to records of other modules (hypotheses, evidence, workshops, qualifications, contacts) are kind plus id, with no foreign keys across modules except `account`.

## As built (differences from the design above, recorded when the feature was implemented)

- **Offer keys.** `opportunity.offer_key`, `outcome.offer_key` and `analytics_fact.offer_key` hold the offer's stable id (`offer-1`, `offer-5`, `offer-6`), not the descriptive `key` slug of `engagement_offer`.
- **Views.** `v_funnel_offer1`, `v_funnel_offer6` and `v_funnel_offer5` give (`account_id`, `step`, `first_at`). `v_pipeline_stage` gives (`opportunity_id`, `account_id`, `step`, `first_at`), one row per opportunity and stage. The Offer 5 view counts a later request and a later held session only for an account that downloaded first.
- **Fact kinds** are exactly those in `FACT_KINDS` (`packages/domain/src/analytics/kpis.ts`), including `invite_accepted` (an accepted invitation action), `outcome_won` and `outcome_corrected` (a correction is not counted again as a closure). A download announced as an offer request of kind `download` is not an `offer_requested` fact.
- **Qualification events** hold one row per source event (unique on `source_event_id`): a `qualification.updated` that carries an outcome is item `outcome`; otherwise it is item `sql_result`.
- **Reasons.** A person opens with a reason in {`new_interest`, `re_engaged`, `other`}; a forward move takes {`progress`, `buyer_confirmed`, `other`}; closing and backward reasons are as in research R-03.
- **Feedback** is `buyer_confirmed` only when its source is a buyer statement and it cites at least one evidence reference that resolves to a buyer-confirmed statement; with no reference it is stored as `observed`. A cited reference that does not resolve, or is not buyer-confirmed, is refused.
- **Experiments.** A criterion is `incomplete` whenever a record needed to count it is missing, whatever the count. After an experiment leaves `draft`, a change to its design, pass bar or end date needs a reason of at least 10 characters and is kept as a revision with the next version number; before that it applies directly. An `extend` decision writes the revision itself.
- **`saved_report`** rows are never updated or deleted (a trigger refuses both): a person's copy is a new row. **`experiment_cohort_member`** may only be removed (a removal needs its reason).
- **Capacity KPI** is left out when no capacity source is given to the stack; **AI and research cost** is the sum of `ai_invocation` cost (every research model call is an invocation).
