# Research: Pipeline, Experiments and Analytics

**Feature**: 012-pipeline-experiments-analytics | **Date**: 2026-12-04

The business source sections §§19, 20, 20.1 and 21 are not in the repository. Every decision below follows:

- the runbook entry for feature 012;
- the guardrails and the constitution;
- Scenarios A, B and C;
- open questions #3 and #15;
- features 002 to 011.

Every number, list and mapping is a labelled hypothesis (open question #61).

## R-01 Modules and boundaries

**Decision**:

- **`opportunities`** (it already exists and holds feature 008's scope requests) gains:
  - the pipeline;
  - outcomes, feedback and qualification events;
  - the commercial value;
  - CRM sync.
- **`analytics`** (an empty stub until now) gains:
  - experiments;
  - the fact ledger, KPIs and targets;
  - saved reports.
- **Dependency direction:**
  - `analytics` may import `opportunities`; `opportunities` never imports `analytics`.
  - Both read other modules only through their public `index.ts`, adding small read-only exports where none exists, as in feature 011.
  - Neither imports `intent`, which stays a leaf (ADR-025). Next-best-action decisions reach analytics only as `nba.decided` outbox events.
  - Neither writes another module's table.

**Rationale**: constitution XVI. There is no import cycle: qualification and workshops never import `opportunities` or `analytics`.

**Alternatives considered**:

- A new `pipeline` module. Rejected: the runbook names `opportunities`, and scope requests already live there.
- Experiments in `opportunities`. Rejected: experiments measure across many accounts and belong with learning.

## R-02 How stages advance: a cursor over the outbox

**Decision**: The job `opportunities.watch` runs every 30 seconds. It reads the outbox from its cursor (`opportunity_cursor`), like feature 010's projector and feature 011's watcher (no dispatcher runs in the process, ADR-023), and maps each event to an account and a target stage. The mapping is `pipeline-stages-1`, a labelled hypothesis.

| Event | Target stage | Account from |
|---|---|---|
| `account.created` | target identified | payload |
| `account.researched` | researched | payload |
| `icp.fit_assessed` (strong or possible) | ICP matched | payload |
| `hypothesis.created` | hypothesis formed | payload |
| `message.replied` (matched), `engagement.recorded` (reply, form, attendance kinds), `lead_magnet.downloaded` | engaged | payload / contact → account |
| `offer.requested`, `lead_magnet.downloaded` | offer requested | payload |
| `workshop.booked` | session booked | workshop → account |
| `workshop.held` | session held | workshop → account |
| `problem.validated` | problem validated | qualification → account |
| `qualification.updated` (SQL met and latest outcome `qualified`, read from qualification) | qualified | qualification → account |
| `scope.requested`, `scoping_call.recorded` (new, R-13) | scoping | qualification → account |

How a move is applied:

- **Forward only.** A target at or behind the current stage changes nothing.
- **Skipped stages.** Stages skipped on the way are written to the history with mode `inferred`.
- **Excluded accounts.** An opportunity is opened on the first mapped event for an account with no open opportunity, unless the account's current ICP fit is excluded or on hold (`icp` public read).
- **Fit changes after opening.** When `icp.fit_assessed` turns an open opportunity's account excluded, the opportunity gets the flag `icp_excluded` for its owner. A person records "disqualified"; nothing closes by itself.
- **Corrections.** A correction of a triggering record never moves the opportunity backwards (FR-007). `workshop.no_show` (new, R-13) on a workshop whose `workshop.held` advanced the opportunity sets the flag `trigger_corrected`.

The cursor makes the job replayable and idempotent: each history entry is unique on (`opportunity_id`, `source_event_id`).

**Rationale**: spec FR-003, FR-006, FR-007; ADR-023.

**Alternatives considered**: Owning modules calling `opportunities` directly. Rejected: it would create import cycles, and a missed call would lose a stage.

## R-03 Manual moves, closing and guards

**Decision**: `POST /opportunities/{id}/stage` takes `to`, `reason_code` and optional `notes` (≤ 300 characters, PHI- and phrase-checked). The pure `canMove(from, to, facts, actor)` in `packages/domain/src/pipeline` decides:

- **Who may move.**
  - People holding `opportunities.edit` may move forward to any open stage up to "proposal", or backward to any earlier stage, with a reason.
  - AI and system actors are refused every manual move (FR-009).
- **Closing stages.**
  - A move to `lost`, `deferred` or `disqualified` needs a reason code from the list below and records an outcome (R-06).
  - A move to `won` needs the current stage to be "proposal".
- **"Qualified".** Refused unless the qualification read says the SQL rule is met and the latest outcome is `qualified` (FR-005).
- **"Proposal".** Publishes `proposal.sent`.

The reason lists (hypotheses):

| List | Reasons |
|---|---|
| Lost | `no_budget`, `no_economic_buyer`, `chose_competitor`, `chose_internal`, `no_decision`, `timing`, `scope_mismatch`, `other` |
| Deferred | `no_economic_buyer`, `no_funding_path`, `timing`, `capacity`, `waiting_on_buyer`, `other` |
| Disqualified | `icp_excluded`, `no_problem`, `not_reachable`, `duplicate`, `other` |
| Won | `scope_agreed`, `other` |
| Backward moves | `correction`, `buyer_regressed`, `other` |

A closed opportunity is final. Re-engaging opens a new opportunity (`POST /opportunities`, a person) with `previous_id` set. One open opportunity per account is enforced by a partial unique index (clarified 2026-12-04).

## R-04 Commercial value (clarified 2026-12-04)

**Decision**:

- **Storage.** `opportunity_value` is append-only. Each row holds `amount_minor` (integer minor units), `currency` (ISO 4217, three letters), `evidence_ref` (kind `qualification_evidence`, `buyer_statement` or `reply_extract`, with its id), who, when and an optional note. The latest row is the current value.
- **Who may record it.** Only people holding the restricted `opportunities.value.record` (Sales and service lead, Administrator). The evidence reference must resolve through the owning module's read, and its evidence status must be `buyer_confirmed`.
- **Who may see it.** Reading it needs `opportunities.value.read` (Sales and service lead, Administrator, read-only executive). The value is removed from every response and export for anyone without that right.
- **Classification.** The column is classified `confidential_commercial`.
- **What never exists.** No weighted value, forecast or probability exists anywhere (FR-008).

**Rationale**: The constitution forbids invented or hypothesised values. Feature 008 keeps no amount. The user's input allows "commercial values only when buyer-confirmed".

## R-05 Qualification events

**Decision**: `opportunities.watch` also turns each of the following into a `qualification_event` row on the account's open opportunity:

- `qualification.updated`
- `problem.validated`
- `economic_buyer.identified`
- `funding_path.confirmed`
- `scoping_call.recorded`

Each row records the item (a fact key, `sql_result` or `outcome`), the old and new status read from the qualification module's fact versions, and the source record. The row is unique on `source_event_id`.

## R-06 Outcomes and feedback

**Decision**:

- **Outcomes.** `outcome` is append-only. Each row holds the opportunity, `result` (`won`, `lost`, `deferred`, `disqualified`), `reason_code`, notes (≤ 300 characters), the offer key, the paid engagement type key, `hypotheses_json` (`[{hypothesisId, verdict: validated|rejected}]`, each resolved through the hypotheses read), `revisit_on` (deferred only), who and when.
  - A correction is a new row with `corrects_id` and a reason.
  - The outcome publishes `outcome.recorded` (identifiers and codes).
  - Hypothesis statuses are never written (FR-019). The hypotheses page lists outcomes that reference the hypothesis through `opportunities`' public read, which only the web app calls.
- **Feedback.** `feedback` is append-only. Each row holds:
  - `subject_kind` (`offer`, `workshop`, `proposal`, `outcome`) and `subject_id`;
  - `source` (`buyer_statement` or `internal_observation`);
  - `evidence_status` (`buyer_confirmed` only with a buyer statement reference, otherwise `observed`);
  - `summary` (≤ 500 characters);
  - `evidence_refs_json`.

  Every text passes the PHI guard and feature 005's restricted-phrase checker (FR-022).

## R-07 Experiments

**Decision**:

- **Tables.**

  | Table | Holds |
  |---|---|
  | `experiment` | the design, window, targets and pass bar as validated JSON (`ExperimentDesignSchema`, `PassBarSchema` in `packages/domain/src/experiments`) |
  | `experiment_revision` | every change to the design or pass bar, and every window extension, with a reason |
  | `experiment_cohort_member` | an account and optional contact, added by a person |
  | `experiment_observation` | a manual note or manual contact attempt |
  | `experiment_decision` | a decision; append-only |

- **The seed: `offer1-two-week-validation`.**
  - Phases: `prep` days 1–3, `contact` days 3–10, `evaluate` days 10–14.
  - Targets: contacts 15–20 and sessions 5–6.
  - The start date is null until the lead starts the experiment; the window is then the start date plus 14 days.
  - The interview script field reads "Buyer Review question set — input required" (open question #3).
  - Every threshold carries `status: hypothesis`.
- **Counting is pure.** `countCriteria(records, passBar, window)` counts from a typed snapshot that `analytics` reads through public exports:

  | Criterion | Met when | Counted from | Incomplete when |
  |---|---|---|---|
  | `sessions_held` | ≥ 5 | cohort accounts' Offer 1 workshops with state `held`, `findings_recorded` or `closed` (not cancelled or no-show) and a session date in the window | never |
  | `delay_and_owner` | ≥ 3 | held sessions whose latest finalised findings have at least one delay source with a description, an owner class and confirmation `confirmed`; counted **per held session** (each Offer 1 workshop has one buyer contact; the workshops model has no per-participant findings), departing from the spec's "per participant" edge case, which is updated | a held session in the window has no finalised findings |
  | `agree_to_scoping` | ≥ 2 | distinct cohort accounts with a scoping call or scope request on or after their held session and up to the window end | never |
  | `funding_path` | ≥ 1 | distinct cohort accounts whose funding path fact is `confirmed` or `hypothesised` (clarified) | a held session's account has no qualification yet |

  Contact attempts are messages sent (`message.sent`) to cohort contacts in the window, plus manual attempts. They exclude contacts that the contacts read reports as suppressed, unsubscribed or non-permitted (FR-012, SC-010).
- **Pure evaluation.** `evaluatePassBar(counts)` returns, per criterion, `met`, `not_met` or `incomplete` with the counted record ids.
- **Pure decision check.** `canDecide(decision, evaluation, actor)`:
  - refuses `pass` unless every criterion is `met`, with no override (clarified);
  - refuses AI and system actors;
  - needs the restricted `experiments.decide`.
- **Decisions.** A decision is `pass`, `fail`, `inconclusive` or `extend`.
  - It keeps `counts_json` (the evaluation at that moment), a rationale (≤ 1,000 characters, PHI- and phrase-checked) and an optional fallback (`prioritise_offer6_icp2` or `benchmark_or_program_scoping`).
  - `extend` requires a new end date, recorded as a revision.
  - Each decision publishes `experiment.decided`.
- **Changing the pass bar.** After the contact phase starts this needs a reason, and keeps the earlier version (FR-017).

**Rationale**: spec US2, FR-010 to FR-017. Counts come from the owning records, so the experiment cannot drift from them.

## R-08 Analytics: a fact ledger from the outbox, SQL views over it

**Decision**: The plan input asks for SQL views or materialised views refreshed by a job, with no warehouse. SQLite (ADR-015) has views but no materialised views, and the modules must not read each other's tables. So:

- **The fact ledger.** The job `analytics.ingest` runs every 60 seconds. It reads the outbox from its cursor (`analytics_cursor`) and appends one row per relevant event to `analytics_fact`:
  - `kind` (a funnel step or operational fact);
  - `account_id`, `offer_key` and `subject_id`;
  - `occurred_at` (the event's time);
  - `source_event_id` (unique);
  - `details_json` (codes only).

  The offer, the campaign's offer and similar details are resolved at ingestion through public reads. Replaying the cursor from the start rebuilds the ledger, so the go-live backfill is just the first run.
- **Current ICP fit.** `analytics_account` (account id, ICP key, fit status, updated by `icp.fit_assessed` facts) gives each account's current fit for the ICP filter. Filters use the fit at query time, a stated choice.
- **The views.** `0034` defines one view per funnel over these two tables: `v_funnel_offer1`, `v_funnel_offer6`, `v_funnel_offer5`, `v_pipeline_stage`. The API runs a parameterised query over each view for the period, ICP and offer.
- **"Refreshed" and "computed at".** The ledger is at most about a minute behind the outbox, which meets "at least hourly" (FR-030). `computed_at` is the ledger's cursor time. `POST /analytics/refresh` runs the ingestion at once.
- **Operational figures without events** are read at query time through public reads:
  - engineer hours (`workshops`: delivery effort);
  - AI and research cost (the providers read of `ai_invocation.cost_micros` and research runs);
  - capacity used (`offers`: `CapacityService`).
- **Reconciliation.** The tests recompute every funnel step directly from the owning records through the same public reads, independently of the ledger. They assert zero differences (SC-001).

**Rationale**: spec FR-024 to FR-030, SC-001, SC-009. A ledger keyed by event id cannot double-count, and replay makes it rebuildable.

**Alternatives considered**:

- Views straight over other modules' tables. Rejected: it couples every module's schema to analytics.
- A warehouse. Rejected: excluded by the plan input.
- Nightly snapshot tables. Rejected: stale, and they would not reconcile mid-day.

## R-09 KPI definitions (`analytics-kpis-1`, labelled hypotheses)

**Decision**: Funnel steps count **distinct accounts** whose first fact of that kind falls in the period (FR-025). A conversion is step *n* ÷ step *n−1* among the accounts counted in step *n−1*. A zero denominator gives `not_applicable`; no facts give `no_data`.

| Group | KPIs (fact kinds) |
|---|---|
| ICP and acquisition | accounts by fit (`icp_fit`), researched (`account_researched`), hypotheses formed and validated (`hypothesis_created`, `hypothesis_validated` from `hypothesis.updated`), contacts reached (`message_sent` distinct contacts), reply rate (`message_replied` ÷ `message_sent`) |
| Offer 1 funnel | invited (`message_sent` in a campaign for Offer 1, or an accepted `invite_offer_1` NBA) → requested (`offer_requested`) → booked → held → delay and owner named (`findings_delay_owner`) → economic buyer identified → funding path confirmed → scoping (`scope_requested` / `scoping_call`) → proposal (`proposal_sent`) → won (`outcome_won`) |
| Offer 6 funnel | invited → requested → booked → held → go/no-go given (`findings_recorded` for Offer 6) → owner, economic buyer and budget owner confirmed (`sql_met`) → scoping within five business days (`scoping_call` within 5 business days of held) → Input Audit proposal → won |
| Offer 5 funnel | downloads (`lead_magnet_downloaded`) → ICP-matched downloads (fit strong or possible at query time) → routed (`offer_recommended` to Offer 1 or 6 after the download) → session requested → held. A download never counts as qualified, and its later request is counted in its own offer's funnel once, from `offer_requested` (FR-025) |
| Pipeline | open opportunities by stage, median days in stage, stage-to-stage conversion, closed by result and reason, and the sum of current buyer-confirmed values (only for viewers with `opportunities.value.read`) |
| Operations | engineer hours per held workshop (prep + session × people), held sessions per month, median response time in calendar hours (inbound reply → `reply.sent`; offer request → `workshop.booked`; clarified), AI and research cost in total, per researched account and per held session, capacity used ÷ limit per offer per month, NBA acceptance rate (`nba.decided` accept ÷ all) |

## R-10 Targets

**Decision**: `kpi_target` is append-only by `(kpi_key, version_no)`. Each row holds `value` (a number; percentages as 0–100), `status` (`hypothesis`, `measured`, `replaced`), `source`, `note`, `reviewed_at`, who and when.

Seeded rows, status `hypothesis`, source "guardrails":

| Target | Value |
|---|---|
| Offer 1 booked → held | 70 |
| Held → scoping | 30 |
| Request → held | 60 |

The seeded Offer 1 experiment thresholds appear as targets too. Every other KPI has no target row and shows "to be provided". Updating a target needs the restricted `analytics.targets.manage` and an audit record.

## R-11 Saved reports

**Decision**: `saved_report` has `id`, `report_key`, `name`, `owner_user_id` (null for the eight system reports), `filters_json` and `created_at`. A person's copy is a new row; the system rows never change.

The report definitions are pure, in `packages/domain/src/analytics/reports.ts`. Each one says which KPI queries it runs and how it presents them:

- `icp_to_scoping`
- `hypotheses_verdicts`
- `signals_before_held`
- `loss_defer_reasons`
- `time_in_stage`
- `cost_per_held_session`
- `targets_vs_actuals`
- `nba_to_sessions`

`signals_before_held` reads, through the signals public read, the approved signals for accounts with a held session, recorded before the session date.

Export is `format=csv` on the report, KPI, pipeline and outcome reads. The CSV holds the same figures and filters, with no contact address, patient-like data or claim text, and drops the value column for viewers without the value right.

## R-12 CRM sync (open question #15)

**Decision**:

- **The interface.** `CrmProvider` in `packages/providers/src/interfaces/crm.ts` has one method, `upsertOpportunity({ ref?, accountName, opportunityId, stage, occurredAt, reasonCode, value? }, idempotencyKey) → { crmRef }`, with a fake in `fakes/crm.ts`.
- **Configuration.** `CRM_PROVIDER` is `none` (the default) or `fake`. No HubSpot or Salesforce adapter is built; one is chosen later by ADR.
- **The push queue.** With a provider on, every opportunity creation, stage change, outcome and value change adds a row to `crm_push`, in the same transaction. The row holds the change id (unique), the payload as codes and names only, `state` (`pending`, `sent`, `failed`), attempts and the last error code.
- **Sending.** The job `crm.push` (60 s) sends pending rows in order per opportunity, stores `crm_ref` in `crm_link`, and retries with backoff up to 8 attempts. After that the row is `failed`, which is audited and listed for administrators (`GET /crm/pushes?state=failed`, retry by `crm.manage`).
- **No pull.** Nothing is pulled except `crm_ref` from the push response. A CRM outage never blocks a stage change.

**Rationale**: spec US6, FR-034 to FR-037; constitution XV; ADR-012 (integration-first).

## R-13 Two new events from owning modules

**Decision**:

- **`scoping_call.recorded`** (feature 008, `qualification` module: `scoping_call_id`, `qualification_id`, `account_id`). It is published when a scoping call is recorded.
- **`workshop.no_show`** (feature 007, `workshops` module: `workshop_id`, `account_id`). It is published on the move to `no_show`.

Both are additive, identifier-only and version 1. Without them the pipeline would have to poll another module's tables for scoping and for corrections.

## R-14 Permissions (hypotheses)

| Permission | Roles | Restricted |
|---|---|---|
| `opportunities.read` | every reader role | no |
| `opportunities.edit` (move stages, outcomes, feedback, reopen) | GTM operator, sales and service lead, administrator | no |
| `opportunities.value.read` | sales and service lead, administrator, read-only executive | no |
| `opportunities.value.record` | sales and service lead, administrator | yes |
| `experiments.read` | every reader role | no |
| `experiments.manage` (create, cohort, observations, start, revise) | GTM operator, sales and service lead, administrator | no |
| `experiments.decide` | sales and service lead, administrator | yes |
| `analytics.read` | every reader role (including the read-only executive) | no |
| `analytics.targets.manage` | sales and service lead, administrator | yes |
| `crm.manage` | administrator | yes |

`isRestrictedPermission` gains the four restricted keys explicitly.

## R-15 Testing

**Decision**:

- **Pure code (table tests).** `canMove`, the stage mapping, `countCriteria`, `evaluatePassBar`, `canDecide`, the KPI arithmetic (`no_data`, `not_applicable`, medians, business days) and the report definitions.
- **Integration tests.**
  - The watcher: each event kind, forward only, inferred and backfilled entries, excluded accounts, the flags, and replay idempotence.
  - Manual moves and guards.
  - Outcomes, feedback and qualification events.
  - The commercial value: rights, evidence and redaction.
  - Experiments: the seed, 4 vs 5 sessions, incomplete findings, a suppressed cohort contact, the decision rights.
  - Ingestion and every funnel against an independent recount over a fixed synthetic event set.
  - Filters, targets, reports and CSV export.
  - CRM: off, fake, outage, retry, no pull.
- **Contract tests.** Every operation.
- **Audit coverage.** Every write route.
- **Screen tests.**
- **A scenario test over HTTP.** Scenario A and B accounts reach their stages, and their funnels reconcile.
