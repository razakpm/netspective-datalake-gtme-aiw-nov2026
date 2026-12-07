# Data Model: Qualification and Paid Scope

Persistence is the interim SQLite adapter behind `Tx` (ADR-015); migrations `0025_qualification.sql` and `0026_scope_request.sql`. Identifiers are text (uuid v7). Times are ISO-8601 UTC text; `occurred_on`, `called_on` and `revisit_on` are local calendar dates in the business time zone. Every column is registered in `COLUMN_CLASSIFICATION` (names and notes are business contact data; nothing is PHI). **Append-only** tables have triggers that refuse UPDATE and DELETE; where only some columns may change, a trigger fixes the rest. **No column on any table holds a price, fee, rate, discount, budget figure, staffing level, service level or warranty**; a test lists every column of both migrations and fails on those words.

## Qualification, facts and evidence (`0025_qualification.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `qualification` | `id` PK; `workshop_id` FK `workshop` not null **unique**; `account_id` FK not null; `contact_id` FK not null; `offer_id` FK `engagement_offer` not null; `created_by`; `created_at` | One per workshop. Every column is fixed by trigger. The service refuses to create one unless the workshop's state is `held`, `findings_recorded` or `closed`. |
| `problem_statement` | `id` PK; `qualification_id` FK; `revision_no` int >= 1; `statement` not null, max 500; `hypothesis_id` FK `account_hypothesis` null; `finding_id` FK `workshop_finding` null; `recorded_by`; `recorded_at`; `unique (qualification_id, revision_no)` | Append-only. The buyer's problem in the buyer's terms. The `problem` fact's value points at one revision. |
| `qualification_evidence` | `id` PK; `qualification_id` FK; `kind` in (`record`,`note`); `evidence_ref_id` FK `evidence_reference` null; `note` null, max 500; `source` in (`workshop`,`call`,`email`) null; `stated_by_label` null, max 120; `buyer_side` int 0 or 1 null; `occurred_on` null; `recorded_by`; `recorded_at` | Append-only. Check: `kind = 'record'` requires `evidence_ref_id` and no note fields; `kind = 'note'` requires `note`, `source`, `stated_by_label`, `buyer_side` and `occurred_on`. A `record` row must belong to the same account (service rule). |
| `qualification_evidence_flag` | `id` PK; `evidence_id` FK; `reason` not null (3 to 300); `flagged_by`; `flagged_at` | Append-only. A flag makes every fact that links the evidence "needs review"; it never changes a status. |
| `qualification_fact` | `id` PK; `qualification_id` FK; `dimension` in (`problem`,`impact`,`owner`,`champion`,`economic_buyer`,`urgency`,`funding_path`,`scope`,`evidence_available`,`next_step`,`budget_owner`); `status` in (`confirmed`,`hypothesised`,`unknown`,`none`); `current_version_no` int >= 1; `lock_no` int >= 1; `updated_at`; `unique (qualification_id, dimension)` | The head, eleven rows per qualification, created together as `unknown`. Check: `status = 'none'` only when `dimension = 'funding_path'`. `id`, `qualification_id` and `dimension` are fixed by trigger. |
| `qualification_fact_version` | `id` PK; `fact_id` FK; `version_no` int >= 1; `status` (as above); `value_json` null; `source` in (`workshop`,`call`,`email`) null; `occurred_on` null; `basis` null, max 300; `change_reason` null, max 300; `via_assessment_id` FK `qualification_assessment` null; `recorded_by`; `recorded_at`; `unique (fact_id, version_no)` | Append-only history. Checks: `confirmed` needs `source` and `occurred_on`; `hypothesised` needs `basis` and, by service rule, at least one evidence link; `unknown` has no `value_json`. A `change_reason` is required by the service whenever a version replaces a status other than `unknown` (no database CHECK: the first recording over `unknown` rests on its basis). A confirmed version has at least one link in the next table and, for the five rule-bearing dimensions, a buyer-organisation link (service rule, tested). |
| `qualification_fact_evidence` | `fact_version_id` FK; `evidence_id` FK; PK (both) | Append-only. |

## Rules, evaluations, drafts and outcomes (`0025_qualification.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `sql_rule` | `id` PK; `version_no` int >= 1 **unique**; `content_json` not null; `rationale` not null (10 to 500); `status` in (`proposed`,`approved`); `proposed_by`; `proposed_at`; `approved_by` null; `approved_at` null | One row is one version of the whole rule set. Check: `status = 'approved'` implies `approved_by`, `approved_at` set and `approved_by <> proposed_by`. After approval every column is fixed. Seed: version 1 approved, proposed by `system`, approved by `system:seed`. The service validates `content_json` against the condition list and refuses Offer 5 entries. |
| `qualification_evaluation` | `id` PK; `qualification_id` FK; `rule_id` FK `sql_rule`; `rule_version_no`; `offer_key`; `sql_met` int 0 or 1; `conditions_json` not null; `facts_read_json` not null; `trigger` in (`fact_change`,`rule_change`,`read`); `evaluated_by` null; `evaluated_at` | Append-only. The latest row for a qualification is its current result. `conditions_json` is `[{ key, met, why, wouldMeet }]`. `facts_read_json` is `[{ dimension, version_no }]`. |
| `qualification_assessment` | `id` PK; `qualification_id` FK; `evaluation_id` FK; `verdict` in (`qualified`,`not_qualified`,`defer`); `content_json` not null (verified draft); `rule_conflict` int 0 or 1; `injection_flagged` int 0 or 1; `ai_invocation_id` FK not null; `model`; `prompt_version`; `schema_version`; `confidence` in (`low`,`medium`,`high`); `rationale` not null, max 300; `review_status` in (`unreviewed`,`accepted`,`dismissed`) default `unreviewed`; `accepted_dimensions_json` null; `reviewed_by` null; `reviewed_at` null; `created_by`; `created_at` | Advisory. Never holds the notes. Only the `review_*` and `accepted_dimensions_json` columns may change, once, from `unreviewed`. There is no `confirmed` status anywhere in `content_json`: the schema cannot express one. |
| `qualification_outcome` | `id` PK; `qualification_id` FK; `outcome` in (`qualified`,`not_qualified`,`defer`); `reason_key` null in the ten reasons; `notes` null (3 to 500); `revisit_on` null; `evaluation_id` FK; `sql_met` int 0 or 1; `change_reason` null (3 to 300); `recorded_by`; `recorded_at` | Append-only. The current outcome is the latest row. Checks: `outcome = 'qualified'` implies `sql_met = 1` and no reason; `not_qualified` and `defer` need `reason_key`; `reason_key = 'other'` needs `notes`; `revisit_on` only with `defer`. The second and later rows need `change_reason` (service rule). |
| `scoping_call` | `id` PK; `qualification_id` FK; `called_on` date not null; `attendees` not null (max 200, labels only); `note` null, max 300; `recorded_by`; `recorded_at` | Append-only. `called_on` is not before the workshop's session date and not in the future (service rule). Recording one clears the workshop's due item. |

**Reason keys** (`reason_key`): `pain_not_material`, `no_clear_owner`, `no_funding_path`, `timing_not_established`, `procurement_friction`, `existing_solution_adequate`, `outside_icp`, `delivery_capability_mismatch`, `no_response`, `other`.

## Scope request (`0026_scope_request.sql`)

| Table | Columns (constraints) | Notes |
|---|---|---|
| `scope_request` | `id` PK; `qualification_id` FK; `workshop_id` FK; `account_id` FK; `offer_id` FK; `engagement_type_key` FK `paid_engagement_type`; `state` in (`requested`,`withdrawn`); `current_revision_no` int >= 1; `lock_no` int >= 1; `created_by`; `created_at`; `withdrawn_by` null; `withdrawn_at` null; `withdraw_reason` null (3 to 300) | **Partial unique index** on (`qualification_id`) where `state = 'requested'`: one open request per qualification. Check: the `withdrawn_*` columns are set exactly when `state = 'withdrawn'`. The link columns are fixed by trigger. Whether it is still supported is computed when read, not stored. |
| `scope_request_revision` | `id` PK; `scope_request_id` FK; `revision_no` int >= 1; `formats_json` not null (array, at most 12 of at most 80); `sources_json` not null (array, at most 8 of at most 120); `senders_json` not null (array, at most 20 of at most 120); `use_case` not null, max 300; `environment` not null, max 120; `change_reason` null (3 to 300; required when `revision_no` > 1); `evaluation_id` FK `qualification_evaluation`; `edited_by`; `edited_at`; `unique (scope_request_id, revision_no)` | Append-only. For an `input_audit` request the service holds `sources` to one or two and `use_case` to one use case. No price, staffing, service-level or warranty column exists. |

## Typed values (validated in `packages/domain/src/qualification/`)

- **Fact value** by dimension: see research R-02. A person value is `{ name ≤ 120, role ≤ 120, contactId? }`; `funding_path` is `{ category }` with the five categories; the text dimensions are `{ text }` with the limits in R-02. An `unknown` fact has no value.
- **Condition keys**: `economic_buyer_named_confirmed`, `funding_confirmed_in_session`, `pilot_owner_named_confirmed`, `budget_owner_named_confirmed`. Rule content: `{ "offers": { "<offer key>": { "conditions": [ ... ] } } }`; the evaluator treats Offer 5 and any key without an entry as never sales-qualified.
- **Assessment content** (`qualification-assessment` 1.0.0, as stored after verification): `entityIds {qualificationId, accountId}`, `proposedFacts[{ dimension (the ten only), status: hypothesised | unknown, value?, evidenceIds, contradictoryEvidenceIds, noteQuotes, basis ≤ 300 }]`, `confirmedFacts[{ factId, dimension }]` (identifiers only; the screen shows the stored fact), `inferences[{ statement ≤ 300, evidenceIds ≥ 1, contradictoryEvidenceIds, basis ≤ 200 }]`, `unknowns[≤ 300]` (at most 15); `verdict`, confidence, rationale, review status, model, prompt and schema version are columns.
- **Read models** (not tables): the *qualification detail* (facts as ten dimensions with the budget owner inside funding path, latest evaluation, current outcome, history, and for an Offer 6 qualification `suggestedScope` {useCase, sources} from the workshop's draft Input Audit scope), the *funding-path assessment* (funding fact + budget owner fact + signals shown as context only) and the *scoping-call due list*.

## State transitions

- **Fact**: `unknown` to `hypothesised`, `confirmed` or (funding path) `none`; any status to any other by a new version; a value change on a `confirmed` fact yields `hypothesised`. A fact is never deleted.
- **Assessment**: `unreviewed` to `accepted` or `dismissed` (once).
- **Outcome**: append-only; the latest is current. `qualified` only while the latest evaluation is sales-qualified.
- **Scope request**: `requested` to `withdrawn` (final); revisions while `requested` and supported. A withdrawn request can be replaced by a new one.
- **Rule set**: `proposed` to `approved` (by someone else); a new version supersedes by number; an approved one never changes.

## Events (identifiers only, strict schemas in `packages/domain/src/events/feature008.ts`)

| Type | Payload |
|---|---|
| `problem.validated` | `qualification_id`, `account_id`, `offer_id` |
| `economic_buyer.identified` | `qualification_id`, `account_id`, `offer_id` |
| `funding_path.confirmed` | `qualification_id`, `account_id`, `offer_id` |
| `qualification.updated` | `qualification_id`, `offer_id`, `sql_met` (boolean), `outcome` (null or one of the three), `rule_version_no` |
| `scope.requested` | `scope_request_id`, `qualification_id`, `offer_id`, `engagement_type_key` |
| `scoping_call.recorded` | `scoping_call_id`, `qualification_id`, `account_id` (added by feature 012 so the pipeline and the experiment can see a scoping call; published in the same transaction as the call) |

No name, note, reason, statement, text, date or amount appears in any event.

## Permissions (added to `packages/domain/src/rbac/permissions.ts`)

`qualification.read`, `qualification.edit`, `qualification.confirm` (restricted), `scope.requests.edit`, `qualification.rules.manage`, `qualification.rules.approve` (restricted). Mapping in research R-13.

## Seed

`sql_rule` version 1 (R-05). The reason keys, the condition keys, the dimension list and the funding categories are constants in the domain package (labelled hypotheses). The paid engagement types and offers exist from feature 005; no price is seeded.
