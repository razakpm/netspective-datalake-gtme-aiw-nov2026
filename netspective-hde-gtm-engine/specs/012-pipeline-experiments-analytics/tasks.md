---
description: "Task list for Feature 012 — Pipeline, Experiments and Analytics"
---

# Tasks: Pipeline, Experiments and Analytics

**Input**: Design documents from `/specs/012-pipeline-experiments-analytics/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included and written first. Constitution Principle XVII forbids shipping automated behaviour without unit, contract and scenario tests. The plan asks for table tests of every pure rule and for an **independent recount** of every funnel step. The acceptance criteria are tests:

- funnel numbers reconcile with the underlying records;
- an experiment decision requires a person, and "pass" is refused unless every criterion is met;
- KPIs filter by period, ICP and offer.

Every pure rule is preceded by its failing table test.

**Organization**: Setup → Foundational (config, permissions, schema, seeds, events, typed values, read exports, composition, harness) → US1 pipeline → US2 experiments → US3 outcomes, feedback and qualification events → US4 analytics → US5 saved reports → US6 CRM sync → screens → scenarios → polish.

## Progress notes (implementation, 2026-12-07)

**Result.** All 62 tasks are done. Gates run on the final tree: `pnpm format`, `pnpm lint` and `pnpm typecheck` clean; `pnpm build` (no package defines a build script, so it does nothing); `pnpm test` 211 files and 2,396 tests (coverage 97.3% statements, 93.1% branches, above the 80% threshold that covers `packages/domain`); `pnpm test:integration` 157 files and 1,266 tests; `pnpm test:contracts` 27 files and 264 tests.

**Quickstart V1 to V40 and their tests** (also in `quickstart.md`): V1, V2, V8 to V11 `pipeline-watcher.int.test.ts`; V3 to V7 `pipeline-moves.int.test.ts`; V12 to V15 `pipeline-outcomes.int.test.ts`; V16 to V23 `experiments.int.test.ts`; V24 to V30 `analytics-reconcile.int.test.ts`; V31 `analytics-reports.int.test.ts`; V32 `analytics-ingest.int.test.ts`; V33 `pipeline-perf.int.test.ts`; V34 to V37 `pipeline-crm.int.test.ts`; V38 and V39 `pipeline-scenarios.int.test.ts`; V40 `audit-coverage.int.test.ts` and `pipeline-rbac-audit.int.test.ts`.

**Performance (V33, SC-009).** One year, 500 accounts, 3,402 fixture steps (7,224 facts, 500 opportunities): seeding 1.3 s, the watcher caught up from the start of the outbox in 1.7 s, the ingestion in 0.2 s, and the slowest KPI, funnel or report read took 35 ms (budget 5 s).

**Confirmed.** No model is called anywhere in this feature (nothing in `opportunities`, `analytics` or the three pure rule folders imports a gateway, a model contract or a provider, except `crm-sync.ts`, which uses the CRM provider type). The new modules write no log line. The sentinel texts of the rbac test (note, rationale, amount) appear in no audit record, event or queued CRM push (`pipeline-rbac-audit.int.test.ts`). With `CRM_PROVIDER=none` no call is made and no `crm_push` or `crm_link` row exists (V34, and the scenario test). No pipeline, experiment or analytics action sends a message, books a session or changes a qualification fact (V8, V13, V20, the scenario test).

**Deviations from the design, and why** (each also recorded in `data-model.md` "As built", the contract or the open-question row #61):

- The contract's `Feedback` response schema inherited `additionalProperties: false` from its input and rejected its own extra fields: it is now a standalone object. `runReport` documents a `422` (a missing or reversed period).
- Analytics keys offers by their stable id (`offer-1`), not the descriptive `key` slug.
- `POST /analytics/refresh` and `POST /analytics/reports` need only `analytics.read`, which every reader role holds, so the audit-coverage test (which needs a role that is refused) lists them as exempt; their success audit is asserted in `analytics-ingest` and `analytics-reports`.
- Feedback is `buyer_confirmed` only for a buyer statement citing evidence that resolves to a buyer-confirmed statement; with no reference it is `observed`. A person's reasons for opening and for a forward move are short lists the research did not give (open question #61).
- A criterion is incomplete whenever a needed record is missing, whatever the count (so "pass" is never called on partial information). A revision after an experiment leaves draft needs a reason of at least 10 characters.
- `qualification.updated` yields one qualification event (the outcome when it carries one, otherwise the SQL result), because the event is unique per source event.
- The pipeline fixture playback (`pipeline-play.ts`) inserts the owning records directly (foreign keys off for the insert) and publishes the matching events at each step's time, instead of driving every owning service. The services themselves are exercised by the watcher, moves, outcomes, experiments and CRM tests, and V14 drives the real qualification service.

**Not verified.**

- SC-008 (the lead reads and decides in under five minutes) is a screen design goal and was not measured.
- The `message.sent` ingestion path (`message_sent` facts, contacts reached, reply rate) and the reply-response-time, AI-cost and capacity figures are covered only with empty or absent data: the fixture replaces message sends with accepted invitations, so the "invited" funnel step is not reconciled with a recount.
- The reconciliation recounts every funnel step except "invited", "proposal" and "won" (the fixed set has no proposal or win) straight from the owning tables.
- The screens were tested in jsdom and typechecked, but `next build` was not run (no package defines a build script) and they were not opened in a browser. The experiment screen offers the decision, observation and evaluation controls only; creating, starting and revising an experiment and changing its cohort are available through the API but have no screen controls yet. The opportunity screen records feedback, corrections, values and moves, but has no field for outcome hypothesis verdicts or for assigning an owner (the API accepts verdicts; no route sets an owner).
- No real CRM adapter exists, by design (open question #15).

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[US#]**: spec user story (US1 pipeline, US2 experiments, US3 outcomes, feedback and qualification events, US4 analytics, US5 saved reports, US6 CRM sync)
- **Standard DoD** (applies to every task):
  - lint, format and typecheck pass, and the listed tests pass;
  - synthetic data only (the synthetic organisations and Scenarios A, B and C of `docs/context/04-acceptance-scenarios.md`);
  - every state change writes an audit event **in the same transaction**, and a refusal is audited too, with codes only;
  - no new column without a `COLUMN_CLASSIFICATION` entry;
  - identifiers and codes only in events, logs and audit records;
  - every free text (notes, feedback, observations, rationale) passes the PHI guard and feature 005's restricted-phrase checker before it is written;
  - no model call anywhere in this feature;
  - no deal value, forecast, weighted pipeline or close probability anywhere;
  - AI and system actors are refused every manual move, value, decision and target change.
- Constraint text quoted from [data-model.md](data-model.md) is verbatim. The stage mapping `pipeline-stages-1`, the reason lists, the KPI definitions `analytics-kpis-1`, the report list, the pass-bar counting rules, the seeded targets, the CRM retry count and the role mapping are **hypotheses**, tracked in open question #61.
- Test files follow features 001–011: domain under `packages/domain/test/`, integration under `apps/api/test/*.int.test.ts`, contracts under `apps/api/test/contract/`, DB under `packages/db/test/`, web under `apps/web/test/`.

## Path Conventions

Web application / modular monolith as features 001–011: `apps/api`, `apps/web`, `packages/{domain,db,providers}`.

- The pipeline, outcomes, feedback, qualification events and CRM sync extend `apps/api/src/modules/opportunities` (which already holds feature 008's scope requests).
- Experiments, the fact ledger, KPIs, targets and reports fill the stub `apps/api/src/modules/analytics`.
- Pure rules live in `packages/domain/src/{pipeline,experiments,analytics}`.
- `analytics` may import `opportunities`, and `opportunities` never imports `analytics`. Both read other modules only through their `index.ts`, neither imports `intent`, and neither writes another module's table (research R-01).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configuration, permissions, entry points and fixtures.

- [x] T001 Write the failing test in `apps/api/test/config.test.ts`, then add to `apps/api/src/config/index.ts` and `.env.example` (research R-02, R-08, R-12, hypotheses): `CRM_PROVIDER` (`none` or `fake`, default `none`), `CRM_MAX_ATTEMPTS` (8), `PIPELINE_WATCH_EVERY_SECONDS` (30), `ANALYTICS_INGEST_EVERY_SECONDS` (60). Expose `config.pipeline { watchEverySeconds, ingestEverySeconds, crmProvider, crmMaxAttempts }`; reject an unknown `CRM_PROVIDER`.
- [x] T002 [P] Add the ten permissions of research R-14 in `packages/domain/src/rbac/permissions.ts` and their descriptions in `packages/db/src/seed/reference.ts`: `opportunities.read`, `opportunities.edit`, `opportunities.value.read`, `opportunities.value.record`, `experiments.read`, `experiments.manage`, `experiments.decide`, `analytics.read`, `analytics.targets.manage`, `crm.manage`.
  - Add `opportunities.value.record`, `experiments.decide`, `analytics.targets.manage` and `crm.manage` to `isRestrictedPermission`.
  - Mapping (hypothesis): every role in `READERS` gets the three `.read` permissions except `opportunities.value.read`, which only `sales_service_lead`, `administrator` and `read_only_executive` hold; `gtm_operator`, `sales_service_lead` and `administrator` get `opportunities.edit` and `experiments.manage`; `sales_service_lead` and `administrator` get `opportunities.value.record`, `experiments.decide` and `analytics.targets.manage`; `administrator` gets `crm.manage`.
  - Update the pinned permission tests (`packages/domain/test/rbac/rbac.test.ts`, `packages/db/test/migrations.int.test.ts`, `apps/api/test/contract/users-auth.contract.test.ts`) and add a test that each new permission is held by exactly those roles.
- [x] T003 [P] Prepare entry points `packages/domain/src/pipeline/index.ts`, `packages/domain/src/experiments/index.ts`, `packages/domain/src/analytics/index.ts` and `packages/domain/src/events/feature012.ts`, exported from `packages/domain/src/index.ts` without name clashes. Add `apps/api/test/pipeline-boundaries.test.ts` asserting that:
  - `opportunities` never imports `analytics`;
  - neither module imports `intent`;
  - both import other modules only through their `index.ts`;
  - no SQL in either module writes a table it does not own (scan for `INSERT|UPDATE|DELETE` on tables other than the 19 of `0034_pipeline_analytics.sql`, the existing scope-request tables, `audit_event`, `outbox`);
  - nothing under `packages/domain/src/{pipeline,experiments,analytics}` imports `@gtm/ai-contracts` or `@gtm/providers`.
- [x] T004 [P] Create synthetic fixtures under `tests/fixtures/analytics/` with a README (synthetic only):
  - `events-core.json`: a fixed, ordered event set across `northvale-hie` (Scenario A to scoping), `riverbend-health` (Scenario B to deferred), a Scenario C download that leads to an Offer 1 request, `helixbio` (excluded), `metro-health-partners` (confirmed problem, no economic buyer, deferred) and `coastal-hie` (confirmed funding path).
  - `experiment-cohorts.json`: a cohort with 4 held sessions, 5 held sessions, 5 held with 2 findings missing, and a cohort that includes `pat.unsubscribed@example.org`.
  - `periods.json`: periods and ICP/offer filters used by the reconciliation tests.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The schema, seeds, events, typed values, the read exports the new modules need, composition and the test harness. **No user-story work starts before this phase is done.**

- [x] T005 Write the failing migration test `packages/db/test/feature012-migrations.test.ts`: migration `0034` applies forward-only; every new table and column is in `COLUMN_CLASSIFICATION`; the append-only tables refuse UPDATE and DELETE (`opportunity_stage_history`, `opportunity_value`, `outcome`, `feedback`, `qualification_event`, `experiment_revision`, `experiment_observation`, `experiment_decision`, `analytics_fact`, `kpi_target`); `opportunity` refuses DELETE, refuses a change to any column but `stage`, `state`, `offer_key`, `paid_type_key`, `owner_user_id`, `flags_json`, `updated_at` and `closed_at`, and refuses any change to a closed row; the four views exist and read only the ledger; every CHECK refuses a violating row:
  - `opportunity`: "One open opportunity per account: **partial unique** index on `account_id` WHERE `state = 'open'`" and "`state = 'closed'` ⇔ the stage is one of `won`, `lost`, `deferred`, `disqualified` ⇔ `closed_at` is set".
  - `opportunity_stage_history`: "**Unique** (`opportunity_id`, `source_event_id`, `to_stage`)" and "`manual` ⇒ a human actor and a reason code; `auto`, `inferred` and `backfilled` ⇒ a system actor and a source event".
  - `opportunity_value`: "`amount_minor` int ≥ 0" and "`currency` (3 upper-case letters)".
  - `outcome`: "`revisit_on` only for `deferred`; `corrects_id` ⇔ `correction_reason`".
  - `feedback`: "`buyer_confirmed` ⇒ `source = 'buyer_statement'` and at least one reference" and "`summary` (1–500)".
  - `qualification_event`: "`source_event_id` **unique**".
  - `experiment_decision`: "`extend` ⇔ `new_ends_on`", and a trigger refuses `pass` when `counts_json` has any criterion not `met`.
  - `experiment_cohort_member`: "**Unique** (`experiment_id`, `account_id`, `contact_id`)".
  - `analytics_fact`: "**Unique** (`source_event_id`, `kind`, `subject_id`)".
  - `kpi_target`: "**Unique** (`kpi_key`, `version_no`)".
  - `experiment`: a change to `design_json`, `pass_bar_json` or `ends_on` after the contact phase starts needs an `experiment_revision` with the next `version_no`.
  - A schema scan fails on any new column named `password`, `secret`, `token`, `price`, `budget`, `probability`, `forecast` or `weighted`, and allows `amount_minor` only on `opportunity_value`.
- [x] T006 Create `packages/db/migrations-sqlite/0034_pipeline_analytics.sql` with the 19 tables, the 4 views and the triggers of T005 exactly as data-model.md, with indexes on `opportunity (state, stage)`, `opportunity_stage_history (opportunity_id, occurred_at)`, `outcome (opportunity_id)`, `analytics_fact (kind, occurred_at)` and `(account_id, kind)`. Quoted constraints:
  - `opportunity.stage`: one of the 16 stage codes.
  - `opportunity_stage_history.mode`: "in (`auto`, `inferred`, `backfilled`, `manual`)".
  - `outcome.result`: "in (`won`, `lost`, `deferred`, `disqualified`)".
  - `feedback.evidence_status`: "in (`buyer_confirmed`, `observed`)".
  - `experiment.state`: "in (`draft`, `running`, `awaiting_decision`, `decided`)".
  - `experiment_decision.decision`: "in (`pass`, `fail`, `inconclusive`, `extend`)", `rationale` "(10–1,000)".
  - `experiment_decision.fallback`: "null in (`prioritise_offer6_icp2`, `benchmark_or_program_scoping`)".
  - `experiment_observation.kind`: "in (`note`, `contact_attempt`)".
  - `kpi_target.status`: "in (`hypothesis`, `measured`, `replaced`)".
  - `crm_push.state`: "in (`pending`, `sent`, `failed`)".
  - Seed the one `opportunity_cursor` row `outbox` with `go_live_at` set to the migration time, and the one `analytics_cursor` row `outbox`, both at the start of the outbox.
- [x] T007 Register every new table and column in `packages/db/src/classification.ts` (`sensitive_operational_metadata`, except `opportunity_value.amount_minor` and `currency`, which are `confidential_commercial`; no PHI, no `business_contact`); update the migrations-list test; make T005 pass.
- [x] T008 [P] Write the failing test `packages/db/test/feature012-seed.test.ts`, then seed in `packages/db/src/seed/reference.ts` (idempotent):
  - the experiment `offer1-two-week-validation` per research R-07: phases `prep` days 1–3, `contact` days 3–10, `evaluate` days 10–14; contact target 15–20 and session target 5–6; the four pass-bar criteria with thresholds 5, 3, 2 and 1, each with status `hypothesis`; the script placeholder "Buyer Review question set — input required"; state `draft`, `started_on` null;
  - the three `kpi_target` rows of research R-10 (70, 30 and 60, status `hypothesis`, source "guardrails");
  - the eight system `saved_report` rows of research R-11 (`owner_user_id` null).
- [x] T009 [P] Write the failing event test `packages/domain/test/events/feature012.test.ts` for strict payloads `opportunity.created` {`opportunity_id`, `account_id`, `previous_id` (nullable)}, `opportunity.stage_changed` {`opportunity_id`, `account_id`, `from_stage`, `to_stage`, `mode`, `reason_code` (nullable)}, `proposal.sent` {`opportunity_id`, `account_id`, `offer_key` (nullable), `paid_type_key` (nullable)}, `outcome.recorded` {`outcome_id`, `opportunity_id`, `account_id`, `result`, `reason_code`}, `experiment.decided` {`experiment_id`, `decision`, `fallback` (nullable)}, and the two events added to owning modules, `scoping_call.recorded` {`scoping_call_id`, `qualification_id`, `account_id`} (in `feature008.ts`) and `workshop.no_show` {`workshop_id`, `account_id`} (in `feature007.ts`); an extra field (a note, a name, an address, an amount) is refused; then implement `packages/domain/src/events/feature012.ts` and the two additions with `toXPayload` helpers and make it pass.
- [x] T010 Emit the two new events from their owning modules (research R-13), test-first in `apps/api/test/pipeline-events.int.test.ts`: `qualification` publishes `scoping_call.recorded` in the same transaction that records a scoping call, and `workshops` publishes `workshop.no_show` in the same transaction that moves a workshop to `no_show`; neither changes any other behaviour; the existing qualification and workshop test suites still pass.
- [x] T011 [P] Write the failing test `packages/domain/test/pipeline/stages.test.ts`, then implement `packages/domain/src/pipeline/stages.ts`: the 16 stage codes in order (FR-001), the open and closing sets, the reason lists of research R-03 (lost, deferred, disqualified, won, backward moves), the flag codes (`icp_excluded`, `trigger_corrected`) and the history modes; plus `packages/domain/src/experiments/design.ts` (kept here, not in US2, because the seed-parse test below and T008 need the schemas before any story starts; `ExperimentDesignSchema`, `PassBarSchema`: criteria `sessions_held`, `delay_and_owner`, `agree_to_scoping`, `funding_path`, each with a positive integer threshold and a status) with a test that the seed of T008 parses.
- [x] T012 [P] Add the read-only exports the two modules need where missing, each without a permission check and with a test in `apps/api/test/pipeline-sources.int.test.ts` (research R-01, R-07, R-08). The bullets are independent units in separate module files, so they can be split between people or done in any order; T013 does not need them, T029 and T042 do:
  - `icp`: `currentFit`, with the fit status and ICP key for an account.
  - `workshops`: workshops by account and offer with state and session date; the latest finalised findings' delay sources (description, owner class, confirmation); delivery effort (prep hours, session hours, people) by workshop.
  - `qualification`: qualification facts with their versions; `sqlMet`; the latest outcome; scoping calls by account; the evidence status of an evidence reference.
  - `hypotheses`: `hypothesisExists(id)` and a hypothesis's account.
  - `contacts`: `checkSuppression`, `contactById`, `accountOfContact`.
  - `campaigns`: the offer a sent message's campaign targets.
  - `offers`: capacity used and limit per offer and month.
  - `engagement`: inbound reply receive times and first human response times.
  - `providers`: the cost of AI and research invocations by account and period.
  - `signals`: approved signals by account recorded before a date.
  - Where feature 011 already added an `intent-read.ts`, reuse it instead of adding a second export.
- [x] T013 Create the composition skeleton `apps/api/src/pipeline-stack.ts` (an empty stack that later stories add to) and wire it in `apps/api/src/app.ts`, `apps/api/test-support/identity-fixture.ts` and an empty handler registry `apps/api/src/worker/pipeline-handlers.ts` registered in `apps/api/src/main.ts`. It composes only what exists at this point. Each story adds its own parts: T023 `opportunities.watch`, T024 the pipeline routes, T031 the experiment routes, T042 `analytics.ingest`, T044 the analytics routes, T051 `crm.push` plus the fake CRM and the `CRM_PROVIDER` fixture option (`crm.push` runs only when a provider is configured). Never compose twice.
- [x] T014 [P] Write the failing test `apps/api/test/pipeline-text.int.test.ts`, then implement a shared `checkFreeText` helper in `apps/api/src/modules/opportunities/text-check.ts` (exported for `analytics`): it runs the existing PHI guard and feature 005's restricted-phrase checker and returns the refusal codes. A patient-like sample and the phrases "AI-ready", an SLA and a price-like phrase are refused. It is used by every note, feedback, observation and rationale.
- [x] T015 Create the harness `apps/api/test-support/pipeline-harness.ts` on top of the existing harnesses (`intent-harness.ts`, `qualification-harness.ts`, `workshops-harness.ts`, `engagement-harness.ts`): seed the synthetic accounts of `tests/fixtures/analytics/events-core.json` through the real services; helpers to run the watcher and the ingestion to the end of the outbox, mark a workshop held, record findings, qualify, record a scoping call, unsubscribe a contact, advance the clock and read the fake CRM's received calls; one smoke test `apps/api/test/pipeline-harness.int.test.ts`.

**Checkpoint**: foundation ready.

---

## Phase 3: User Story 1 — A lightweight pipeline with stage history (Priority: P1) 🎯 MVP

**Goal**: One open opportunity per account. Stages up to "scoping" advance from the owning features' events, forward only, with inferred and backfilled history. People move to "proposal", close with a reason and an outcome, or move back. No value or probability exists, except a buyer-confirmed, right-gated value.

**Independent Test**: Run the synthetic Scenario A and B accounts through their events, check each opportunity's stages, history, actors and flags, and that no value or probability exists unless a confirmed one was recorded (V1 to V11).

### Tests for User Story 1 (write first; they must fail)

- [x] T016 [P] [US1] Table tests `packages/domain/test/pipeline/mapping.test.ts` and `advance.test.ts` for `pipeline-stages-1` and `advance(current, target)` (research R-02): every event of the mapping table gives its target stage; a target at or behind the current stage changes nothing; skipped stages are returned as `inferred` entries in order; an event before `go_live_at` gives mode `backfilled`; `message.replied`, `engagement.recorded` and `lead_magnet.downloaded` map as listed; identical on repeat.
- [x] T017 [P] [US1] Table tests `packages/domain/test/pipeline/move.test.ts` for `canMove(from, to, facts, actor)` (research R-03): forward to any open stage up to `proposal` and backward with a reason are allowed for a human with `opportunities.edit`; `qualified` is refused unless the SQL rule is met and the latest outcome is `qualified` (`sql_not_met`); `won` is refused unless the stage is `proposal` (`proposal_required`); a closing stage needs a reason from its list (`reason_required`); a closed opportunity refuses every move (`opportunity_closed`); AI and system actors are refused every manual move (`human_required`); every refusal returns its code.
- [x] T018 [P] [US1] Integration test `apps/api/test/pipeline-watcher.int.test.ts` (V1, V2, V8 to V11): the watcher opens an opportunity at `target_identified` and advances it through the fixture events with one history entry per stage, system actor and the source event; a workshop held with no booking seen fills the skipped stages as `inferred`; a correction (`workshop.no_show` after held) never moves the stage back and sets the flag `trigger_corrected`; an excluded account (`helixbio`) gets no opportunity, and an account whose fit turns excluded after opening gets the flag `icp_excluded` but is not closed; running the watcher twice, and re-running from a copied cursor, adds no duplicate history; the first run over existing accounts opens one opportunity per non-excluded account with history marked `backfilled`; each opening publishes `opportunity.created` and each move `opportunity.stage_changed`, with one audit record each.
- [x] T019 [P] [US1] Integration test `apps/api/test/pipeline-moves.int.test.ts` (V3 to V7): moves and refusals as T017 through the real service, audited; closing records an outcome and publishes `outcome.recorded`; a move to `proposal` publishes `proposal.sent`; a value without a buyer-confirmed evidence reference is refused `evidence_not_buyer_confirmed`; a value recorded by the Sales and service lead is a new version, hidden from an operator in JSON and CSV and shown to the executive; no response, export or event ever contains a forecast, weighted value or probability; an AI actor and a system actor are refused (`human_required`) and the refusal is audited; a person can open a new opportunity linked to a closed one, and refuses while one is open (`open_opportunity_exists`).
- [x] T020 [P] [US1] Contract tests in `apps/api/test/contract/pipeline.contract.test.ts` for `listOpportunities` (filters, CSV), `openOpportunity`, `getOpportunity`, `moveOpportunityStage` and `recordOpportunityValue` (200/201, 403 audited, 404, 409, 422 with the stable codes).

### Implementation for User Story 1

- [x] T021 [P] [US1] Implement `packages/domain/src/pipeline/mapping.ts` (`pipeline-stages-1`), `advance.ts` and `move.ts` (pure); export from `packages/domain/src/pipeline/index.ts`; make T016 and T017 pass.
- [x] T022 [US1] Implement `apps/api/src/modules/opportunities/pipeline.ts`: open (system or person, one open per account, `previous_id`), move (guards via `canMove`, history in the same transaction, owner, flags, offer and paid type from the events), the closing move that writes the outcome row and publishes its events, the commercial value (rights, evidence resolved through the qualification read and `buyer_confirmed`, new version per change); audit every success and refusal; free texts through `checkFreeText`.
- [x] T023 [US1] Implement `apps/api/src/modules/opportunities/watcher.ts` and wire `opportunities.watch` in `apps/api/src/worker/pipeline-handlers.ts`: read the outbox from `opportunity_cursor`, map each event to an account and target stage through `mapping.ts`, apply `advance` in one transaction per account with `source_event_id`, honour `go_live_at` for `backfilled`, skip excluded or on-hold accounts, set and clear the flags, advance the cursor; idempotent on replay.
- [x] T024 [US1] Implement `apps/api/src/modules/opportunities/pipeline-read.ts` (public reads for `analytics` and the web) and `pipeline-routes.ts` (`GET /opportunities`, `POST /opportunities`, `GET /opportunities/{id}`, `POST /opportunities/{id}/stage`, `POST /opportunities/{id}/value`; the value is stripped from every response and export for callers without `opportunities.value.read`); export from `apps/api/src/modules/opportunities/index.ts`; make T018 to T020 pass.

**Checkpoint**: the pipeline moves from events and by people, with history and without invented values.

---

## Phase 4: User Story 2 — Run the Offer 1 two-week validation experiment (Priority: P1)

**Goal**: The seeded experiment counts its four pass-bar criteria from the owning records, shows each as met, not met or incomplete with the records behind it, and only a person with the restricted decision right records the decision; "pass" is refused unless every criterion is met.

**Independent Test**: Seed the experiment, run cohorts with 4 and 5 held sessions, check the counts and states, the refusal of "pass", and that only a person can decide (V16 to V23).

### Tests for User Story 2 (write first; they must fail)

- [x] T025 [P] [US2] Table tests `packages/domain/test/experiments/count.test.ts`, `evaluate.test.ts` and `decide.test.ts` (research R-07):
  - `countCriteria`: `sessions_held` counts Offer 1 workshops in `held`, `findings_recorded` or `closed` with a session date in the window (never cancelled or no-show); `delay_and_owner` counts held sessions whose latest finalised findings have a delay source with a description, an owner class and confirmation `confirmed` (per held session); `agree_to_scoping` counts distinct cohort accounts with a scoping call or scope request on or after their held session and up to the window end; `funding_path` counts distinct cohort accounts with a funding path `confirmed` or `hypothesised`; sessions outside the window are shown but not counted; contact attempts are messages sent to cohort contacts plus manual attempts, excluding suppressed, unsubscribed and non-permitted contacts.
  - `evaluatePassBar`: each criterion `met`, `not_met` or `incomplete` (a held session in the window with no finalised findings makes `delay_and_owner` incomplete; a held session's account with no qualification makes `funding_path` incomplete), with the record ids counted and what is missing.
  - `canDecide`: `pass` is refused unless every criterion is `met` (`pass_bar_not_met`, `pass_bar_incomplete`), with no override; `fail`, `inconclusive` and `extend` are allowed; `extend` needs a new end date; AI and system actors are refused; a decision carries the evaluation at that moment.
- [x] T026 [P] [US2] Integration test `apps/api/test/experiments.int.test.ts` (V16 to V23): the seed is listed with its phases, targets and four criteria labelled hypothesis, and the script placeholder; with 4 held Offer 1 workshops the evaluation shows `sessions_held` not met (4 of 5) with the record ids and `pass` is refused; with 5 held and 2 without finalised findings `delay_and_owner` is incomplete and `inconclusive` is accepted; with all met the Sales and service lead's `pass` is kept with the counts and rationale and publishes `experiment.decided`; `fail` with the fallback `prioritise_offer6_icp2` is recorded and changes no rule, ICP, routing or offer; a cohort contact for `pat.unsubscribed@example.org` is shown not contactable and counts toward neither the target nor the attempts; an operator, an AI actor and a system actor cannot decide (403, `human_required`, audited); a pass-bar change after the contact phase starts is refused without a reason and kept as a revision with one; an `extend` records a revision; an experiment past its end date with no decision reads as `awaiting_decision`; building a cohort sends nothing; every free text passes `checkFreeText`.
- [x] T027 [P] [US2] Contract tests in `apps/api/test/contract/experiments.contract.test.ts` for `listExperiments`, `createExperiment`, `getExperiment`, `startExperiment`, `reviseExperiment`, `changeExperimentCohort`, `recordExperimentObservation` and `decideExperiment` (200/201, 403 audited, 404, 409, 422 with the stable codes).

### Implementation for User Story 2

- [x] T028 [P] [US2] Implement `packages/domain/src/experiments/count.ts`, `evaluate.ts` and `decide.ts` (pure, over a typed snapshot); export from `packages/domain/src/experiments/index.ts`; make T025 pass.
- [x] T029 [US2] Implement `apps/api/src/modules/analytics/experiment-snapshot.ts`: read the owning modules' public exports (T012) into the counting snapshot for an experiment's cohort and window, with contactability computed now; identifiers and codes only.
- [x] T030 [US2] Implement `apps/api/src/modules/analytics/experiments.ts`: create (validated by the schemas), start (sets the window, `started_on` plus 14 days for the seed), revise (after the contact phase a reason is required and the earlier version is kept as an `experiment_revision`, in the same transaction), cohort add and remove, observations (labelled manual), decisions (via `canDecide`, rights, counts kept, `experiment.decided`), and the derived `awaiting_decision` state; audit every success and refusal; free texts through `checkFreeText`.
- [x] T031 [US2] Implement the experiment routes in `apps/api/src/modules/analytics/routes.ts` (`GET`/`POST /experiments`, `GET /experiments/{id}`, `POST /experiments/{id}/start`, `/revisions`, `/cohort`, `/observations`, `/decisions`) and export the module's public surface from `apps/api/src/modules/analytics/index.ts`; make T026 and T027 pass.

**Checkpoint**: the Offer 1 validation can be run and decided by a person.

---

## Phase 5: User Story 3 — Record why things were won, lost or deferred (Priority: P1)

**Goal**: Outcomes with hypotheses validated or rejected (never changing a hypothesis), corrections, feedback, and qualification events on the opportunity's history.

**Independent Test**: Close synthetic opportunities as won, lost and deferred with reasons and hypothesis links; check the stored outcome, the qualification events, and that hypothesis statuses are untouched (V12 to V15).

### Tests for User Story 3 (write first; they must fail)

- [x] T032 [P] [US3] Integration test `apps/api/test/pipeline-outcomes.int.test.ts` (V12 to V15): `proposal` → `won` records the outcome with the offer, the paid engagement type and the hypothesis verdicts, each resolved through the hypotheses read (an unknown hypothesis is refused `hypothesis_not_found`), and no hypothesis status changes; the outcome is listed for the hypothesis through the public read; `metro-health-partners` deferred with `no_economic_buyer` and a revisit date keeps both and sends nothing on that date; a correction is a new outcome with `corrects_id` and a reason, the earlier kept; feedback with source `buyer_statement` and evidence is `buyer_confirmed`, one without evidence is `observed`, and a `buyer_confirmed` claim without a statement reference is refused; feedback and notes with patient-like text or "AI-ready" are refused (`phi_guard`, `restricted_phrase`); each fact confirmed, rule result changed, outcome recorded or scoping call recorded in feature 008 adds one `qualification_event` with the old and new status, unique per source event.
- [x] T033 [P] [US3] Contract tests for `correctOutcome` and `recordFeedback` in `apps/api/test/contract/pipeline.contract.test.ts` (201, 403 audited, 404, 422).

### Implementation for User Story 3

- [x] T034 [US3] Implement `apps/api/src/modules/opportunities/outcomes.ts`: corrections (new row, `corrects_id`, reason), the hypothesis verdict resolution, feedback with its evidence-status rule, and the public read that lists outcomes by hypothesis (`pipeline-read.ts`); audit every write; free texts through `checkFreeText`; no write to any hypothesis table.
- [x] T035 [US3] Extend `apps/api/src/modules/opportunities/watcher.ts` to write `qualification_event` rows from `qualification.updated`, `problem.validated`, `economic_buyer.identified`, `funding_path.confirmed` and `scoping_call.recorded` (research R-05), reading the old and new status from the qualification fact versions; unique on the source event.
- [x] T036 [US3] Add `POST /opportunities/{id}/outcomes` and `POST /opportunities/{id}/feedback` to `pipeline-routes.ts` (needing `opportunities.edit`); make T032 and T033 pass.

**Checkpoint**: the learning records exist and link to hypotheses without touching them.

---

## Phase 6: User Story 4 — GTM analytics with source targets beside actuals (Priority: P2)

**Goal**: Six KPI groups computed from a fact ledger built from the outbox, with targets beside actuals, filters by period, ICP and offer, and every figure reconciling with an independent recount.

**Independent Test**: Load the fixed synthetic event set, ingest, and check every funnel step and KPI against a direct recount from the owning records; check filters, labels, empty data and refresh (V24 to V33).

### Tests for User Story 4 (write first; they must fail)

- [x] T037 [P] [US4] Table tests `packages/domain/test/analytics/figures.test.ts`, `kpis.test.ts` and `targets.test.ts`: conversion between steps (a zero denominator gives `not_applicable`, no facts give `no_data`), the median, calendar-hour response time, business-day arithmetic for "scoping within five business days" (Monday to Friday), the funnel step definitions of research R-09 for Offer 1, Offer 6 and Offer 5 (a download never counts as qualified; its later request counts once in its own offer's funnel), the seeded targets, and "to be provided" for a KPI without a target; identical on repeat.
- [x] T038 [P] [US4] Integration test `apps/api/test/analytics-ingest.int.test.ts`: the ingestion appends one fact per relevant event with the event's time, offer and codes only; running it twice, and replaying from the start, adds no duplicate (unique on the source event); `analytics_account` follows `icp.fit_assessed`; `computedAt` equals the cursor time; `POST /analytics/refresh` ingests at once and returns the new time (V32); events from `intent` are ignored except `nba.decided`.
- [x] T039 [P] [US4] Reconciliation test `apps/api/test/analytics-reconcile.int.test.ts` (V24 to V30): over `events-core.json`, every funnel step of the three funnels, every pipeline KPI and every operations KPI equals a recount computed in the test directly from the owning records through the public reads, independent of the ledger, with **0 differences**; filters by period, ICP and offer count only matching accounts and echo the filters; targets show beside actuals with status and review time and "to be provided" otherwise; an empty period reads `no_data`; a zero denominator reads `not_applicable`; a Scenario C download that leads to an Offer 1 request is in the Offer 5 funnel, never qualified, and counted once in Offer 1 "requested"; updating a target by a target manager keeps the earlier version and is audited, and an operator is refused; the sum of buyer-confirmed values is present only for callers with `opportunities.value.read`; no `pat.unsubscribed@example.org` contact counts as an attempt (SC-010).
- [x] T040 [P] [US4] Contract tests in `apps/api/test/contract/analytics.contract.test.ts` for `getOfferFunnels`, `getQualificationAnalytics`, `getKpis`, `refreshAnalytics`, `listTargets` and `updateTarget` (200/201, 403 audited, 422 `invalid_period`, CSV).

### Implementation for User Story 4

- [x] T041 [P] [US4] Implement `packages/domain/src/analytics/kpis.ts` (`analytics-kpis-1`: fact kinds, funnel steps, definitions, groups), `figures.ts`, `targets.ts` (seeded targets) and `csv.ts` (escaping writer); export from `packages/domain/src/analytics/index.ts`; make T037 pass.
- [x] T042 [US4] Implement `apps/api/src/modules/analytics/ingest.ts` and wire `analytics.ingest` in `apps/api/src/worker/pipeline-handlers.ts`: read the outbox from `analytics_cursor`, resolve the offer and other details through the public reads (T012), append `analytics_fact` rows and update `analytics_account` in one transaction per batch, advance the cursor; idempotent on replay.
- [x] T043 [US4] Implement `apps/api/src/modules/analytics/kpis.ts`: parameterised queries over the four views for the period, ICP (current fit) and offer; the operations figures read at query time through the public reads (engineer hours, AI and research cost, capacity used, response time, NBA acceptance from `nba.decided` facts); each figure carries its definition, display state, target and the record ids counted; targets (list, new version with the restricted right, audit).
- [x] T044 [US4] Add the analytics routes to `apps/api/src/modules/analytics/routes.ts` (`GET /analytics/offers`, `/qualification`, `/kpis`, `POST /analytics/refresh`, `GET /analytics/targets`, `POST /analytics/targets/{kpiKey}`) with `format=csv` (the value column dropped without the value right; no contact address, patient-like data or claim text); make T038 to T040 pass.

**Checkpoint**: every KPI reconciles with the records and filters by period, ICP and offer.

---

## Phase 7: User Story 5 — Saved reports that answer the learning questions (Priority: P2)

**Goal**: One saved report per learning question, runnable with the same filters, with people's own copies, exportable.

**Independent Test**: Run each of the eight reports over the fixed set and check its answer against a direct count; save a copy; export (V31).

### Tests for User Story 5 (write first; they must fail)

- [x] T045 [P] [US5] Table tests `packages/domain/test/analytics/reports.test.ts` for the eight report definitions (`icp_to_scoping`, `hypotheses_verdicts`, `signals_before_held`, `loss_defer_reasons`, `time_in_stage`, `cost_per_held_session`, `targets_vs_actuals`, `nba_to_sessions`): each names the KPI queries it runs and its columns; the loss and deferral reasons sum to the number of lost and deferred opportunities in the period.
- [x] T046 [P] [US5] Integration test `apps/api/test/analytics-reports.int.test.ts` (V31) and contract tests for `listReports`, `saveReportCopy` and `runReport` in `apps/api/test/contract/analytics.contract.test.ts`: each system report runs over the fixed set and matches a recount (including `signals_before_held` through the signals read); a saved copy belongs to the caller, the original is unchanged, and a system row cannot be changed; the CSV matches the screen figures and filters and contains no contact address, patient-like data or claim text.

### Implementation for User Story 5

- [x] T047 [US5] Implement `packages/domain/src/analytics/reports.ts` and `apps/api/src/modules/analytics/reports.ts` (list, run with saved filters overridable by query, save a copy under the caller) and the routes `GET`/`POST /analytics/reports` and `GET /analytics/reports/{id}/run` (CSV supported); make T045 and T046 pass.

**Checkpoint**: the learning questions are answerable from saved reports.

---

## Phase 8: User Story 6 — Optional CRM sync of stage changes (Priority: P3)

**Goal**: With a provider on, each stage change, outcome and value change is pushed once; nothing is pulled; with none, nothing is sent.

**Independent Test**: With the fake CRM on, move opportunities and check exactly what was sent, that it was sent once per change, and that an outage never blocks a stage change (V34 to V37).

### Tests for User Story 6 (write first; they must fail)

- [x] T048 [P] [US6] Provider contract test `packages/providers/test/crm.contract.test.ts` for `CrmProvider.upsertOpportunity`: one call per idempotency key returns the same `crmRef`; the payload type admits only account name, opportunity reference, stage, time, reason code and value, and no contact, note, evidence or AI field.
- [x] T049 [P] [US6] Integration test `apps/api/test/pipeline-crm.int.test.ts` (V34 to V37) and contract tests for `listCrmPushes` and `retryCrmPush` in `apps/api/test/contract/pipeline.contract.test.ts`: with `CRM_PROVIDER=none` no call is made and no `crm_push` row exists; with `fake`, each opportunity creation, stage change, outcome and value change adds one row in the same transaction and one push, the payload contains only the allowed fields, and `crm_ref` is stored; an outage leaves stage changes succeeding, retries with backoff, and moves the row to `failed` after `CRM_MAX_ATTEMPTS`, audited and listed; `crm.manage` retry returns a failed push to pending, other roles are refused; a change made in the fake is never applied to the engine.

### Implementation for User Story 6

- [x] T050 [P] [US6] Implement `packages/providers/src/interfaces/crm.ts` (`CrmProvider`) and `packages/providers/src/fakes/crm.ts` (records calls, idempotent by key, scriptable failures); export from `packages/providers/src/index.ts`; make T048 pass. This is the first place the fake CRM exists.
- [x] T051 [US6] Implement `apps/api/src/modules/opportunities/crm-sync.ts`: enqueue a `crm_push` row for each opportunity creation, stage change, outcome and value change inside the same transaction (only when a provider is configured); the `crm.push` job sends pending rows in order per opportunity, stores `crm_link`, retries with backoff, marks `failed` after `CRM_MAX_ATTEMPTS`; add `GET /crm/pushes` and `POST /crm/pushes/{id}/retry` (needing `crm.manage`); register `crm.push` in `apps/api/src/worker/pipeline-handlers.ts` and add the fake CRM and the `CRM_PROVIDER` option to `apps/api/test-support/identity-fixture.ts` and the harness; make T049 pass.

**Checkpoint**: the optional CRM sync works against the fake and can be left off.

---

## Phase 9: Screens

**Purpose**: The operator screens for the pipeline, experiments, analytics and reports. Screen tests run in the root unit project (`apps/web/test/*.test.tsx`).

- [x] T052 [P] Web client `apps/web/src/lib/pipeline-api.ts` (typed calls for all 26 operations, error messages for the stable codes in `apps/web/src/lib/catalogue-http.ts`) and fakes `apps/web/test/pipeline-fakes.ts`; test `apps/web/test/pipeline-api.test.ts`.
- [x] T053 [P] Pipeline screens `apps/web/src/app/pipeline/{page.tsx,pipeline-board.tsx}` and `apps/web/src/app/pipeline/[id]/{page.tsx,opportunity-view.tsx}`: the board by stage with filters; the detail with the stage history (mode and actor shown), qualification events, outcomes, feedback and flags; move, close (reason and outcome form), outcome correction, feedback and value controls hidden or disabled without the right; the value shown only to holders of `opportunities.value.read`; no forecast or probability anywhere; tests `apps/web/test/pipeline-board.test.tsx`, `opportunity-view.test.tsx`.
- [x] T054 [P] Experiment screens `apps/web/src/app/experiments/{page.tsx,[id]/page.tsx,experiment-view.tsx}`: the list; the detail with the phases, cohort (contactability), observations, revisions, and the evaluation with each criterion's state, counts and record links; the decision form that disables "pass" unless every criterion is met and explains why; tests `apps/web/test/experiment-view.test.tsx`.
- [x] T055 [P] Analytics screens `apps/web/src/app/analytics/{page.tsx,kpi-view.tsx,reports.tsx}`: filters (period, ICP, offer) echoed with the figures; funnels with each step's count, conversion and the target beside it labelled hypothesis, measured or replaced, or "to be provided"; "no data" and "not applicable" states; the computed-at time and a refresh control; target update for managers; reports with run, save a copy and CSV export; tests `apps/web/test/kpi-view.test.tsx`, `reports.test.tsx`.
- [x] T056 Add the nav items "Pipeline", "Experiments" and "Analytics" (`opportunities.read`, `experiments.read`, `analytics.read`) in `apps/web/src/components/nav.tsx` and update `apps/web/test/nav.test.tsx` (the read-only executive sees all three and no edit controls).

---

## Phase 10: Scenarios

- [x] T057 End-to-end scenario test `apps/api/test/pipeline-scenarios.int.test.ts` over HTTP with the real stack (quickstart V38, V39): Scenario A (`northvale-hie` reaches `session_held`, then `qualified` only when its SQL rule is met) and Scenario B (`riverbend-health` reaches `session_held`, then `deferred` with a reason) run through the events of the owning features; both funnels and the pipeline KPIs reconcile with the recount; the Offer 1 experiment with the Scenario A cohort shows its evaluation and refuses `pass` until every criterion is met; a read-only executive reads the pipeline, experiments and analytics and every write returns 403 and is audited; with `CRM_PROVIDER=none` nothing leaves the process; no message, booking or qualification change results from any pipeline action.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [x] T058 [P] `apps/api/test/pipeline-rbac-audit.int.test.ts` and drivers in `apps/api/test/audit-coverage.int.test.ts` for every new write route (`openOpportunity`, `moveOpportunityStage`, `correctOutcome`, `recordFeedback`, `recordOpportunityValue`, `createExperiment`, `startExperiment`, `reviseExperiment`, `changeExperimentCohort`, `recordExperimentObservation`, `decideExperiment`, `refreshAnalytics`, `updateTarget`, `saveReportCopy`, `retryCrmPush`): each role lacking the right gets 403 and one audited refusal; AI and system actors can never move a stage manually, record a value, decide or change a target; each write writes exactly one audit record on success and one on refusal, with no note, rationale, amount, name or address in the record, the events or the logs.
- [x] T059 [P] Finish `apps/api/test/contract/pipeline.contract.test.ts`, `experiments.contract.test.ts` and `analytics.contract.test.ts` with the all-operations check: every operation in `contracts/pipeline.openapi.yaml` (26) has at least one conforming real response; fix any mismatch by changing the contract and noting it in the progress notes.
- [x] T060 [P] Performance check in `apps/api/test/pipeline-perf.int.test.ts` (SC-009), with a deterministic seeded generator `apps/api/test-support/pipeline-load.ts` (synthetic organisation names and codes only, a fixed random seed, 500 accounts, one year of events fed through the real ingestion): over one year of synthetic facts for 500 accounts, every KPI and report read completes in under five seconds, the watcher and ingestion each catch up in minutes (record the times).
- [x] T061 [P] Documentation: write `docs/adr/ADR-026-pipeline-experiments-analytics.md` (the outbox-fed fact ledger with views, the cursor watcher for stages, forward-only automatic stages with inferred and backfilled history, human-only closing, the buyer-confirmed gated value, the experiment decision rule, the per-session counting, the push-only optional CRM, the two new events); update `docs/context/05-open-questions.md` row #61 with what was built; update the contract, `data-model.md` and `quickstart.md` wherever the implemented shapes differ (record each difference); update feature 007's and 008's specs to note the two new events.
- [x] T062 Run `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:contracts`; confirm `packages/domain` coverage stays at or above 80%; walk quickstart V1 to V40 and record the V-to-test mapping, the test counts, every deviation and everything not verified in a "Progress notes" section near the top of this file; record SC-008 (the lead reads and decides in under five minutes) as a screen design goal, not an automated test, and not measured; confirm no event, log or audit record carries a note, rationale, amount or address, that `CRM_PROVIDER=none` makes no call, and that no model is called.

---

## Dependencies & Execution Order

- **Phase 1** (T001–T004) has no dependencies; T002 to T004 can run in parallel with T001.
- **Phase 2** (T005–T015) depends on Phase 1.
  - T005 → T006 → T007.
  - T008 follows T007.
  - T009, T011, T012 and T014 are independent.
  - T010 follows T009.
  - T013 follows T012 and T014.
  - T015 is last.
  - **Blocks all stories.**
- **US1 (Phase 3)** depends on Phase 2 and is the MVP. **US2 (Phase 4)** depends only on Phase 2 (nothing in T025–T031 reads opportunities, so it does not wait for US1); it can start once T012 and T014 are done. **US3 (Phase 5)** depends on US1 (it extends the watcher and the closing move).
- **US4 (Phase 6)** depends on Phase 2 and reads facts that US1 to US3 produce, so its reconciliation test needs US1 and US3; the ledger and arithmetic can start earlier. **US5 (Phase 7)** depends on US4. **US6 (Phase 8)** depends on US1 and US3 (what it pushes).
- **Screens (Phase 9)** need the routes of the stories they serve. **Scenarios (Phase 10)** need US1 to US4. **Polish (Phase 11)** needs everything it checks.
- Within each story: tests first and failing, then pure domain code, then services, then routes and contract cases.

## Parallel Opportunities

- Phase 1: T002, T003, T004. Phase 2: T008, T009, T011, T012, T014 are independent files.
- US1: T016 to T020 together; T021 in parallel with T022's test setup.
- US2: T025 to T027 together; T028 beside T029.
- US3: T032 and T033 together. US4: T037 to T040 together; T041 beside T042.
- US2 and US4's domain work (T028, T041) can proceed in parallel with US1 by different people once Phase 2 is done; the API services follow story order.
- Screens: T052 to T055. Polish: T058 to T061.

### Parallel example (User Story 1)

```text
T016 packages/domain/test/pipeline/mapping.test.ts and advance.test.ts
T017 packages/domain/test/pipeline/move.test.ts
T018 apps/api/test/pipeline-watcher.int.test.ts
T020 apps/api/test/contract/pipeline.contract.test.ts
```

## Implementation Strategy

- **MVP**: Phases 1 and 2, US1: every account has an opportunity that moves from events and by people, with history, closing outcomes and no invented value. Stop and validate V1 to V11.
- **Then the Offer 1 experiment** (US2, valuable on its own: the runbook's first thing to validate), **then the learning records** (US3), **then analytics** (US4) **and reports** (US5), **then the optional CRM** (US6), then screens, the scenario test and polish.
- **Scope guard**: no model, no deal value, forecast or probability, no message, booking, suppression, ICP, routing or offer change from any pipeline or experiment action, no pull from a CRM, no real CRM adapter, no new dependency.

## Notes

- Total tasks: 62 (T001–T062). Per phase: Setup 4, Foundational 11, US1 9, US2 7, US3 5, US4 8, US5 3, US6 4, Screens 5, Scenarios 1, Polish 5.
- Every task names its file path. Quoted constraints are copied from data-model.md.
