# Quickstart: Pipeline, Experiments and Analytics

**Feature**: 012-pipeline-experiments-analytics | **Date**: 2026-12-04

This guide covers how to run and validate the feature.

- **Data.** Synthetic only: the accounts of `docs/context/04-acceptance-scenarios.md` and Scenarios A, B and C. Fixed synthetic event sets are in `tests/fixtures/analytics/`.
- **CRM.** The fake.
- **What is sent.** Nothing reaches anyone.

## Prerequisites

- Node.js 22 LTS and pnpm. Run `pnpm install` at the repository root.
- No new environment variable is required. Four are optional, all with defaults: `CRM_PROVIDER` (`none` by default, `fake` in tests), `CRM_MAX_ATTEMPTS` (8), `PIPELINE_WATCH_EVERY_SECONDS` (30) and `ANALYTICS_INGEST_EVERY_SECONDS` (60).

## Run

```bash
pnpm test                 # pure tables: canMove, stage mapping, pass bar, canDecide, KPI arithmetic, reports
pnpm test:integration     # watcher, stages, outcomes, values, experiments, ingestion, reconciliation, CRM, scenarios
pnpm test:contracts       # every operation in contracts/pipeline.openapi.yaml
# the pipeline, experiment and analytics screens run in the unit project (apps/web/test/*.test.tsx)
```

## Validation scenarios

### Pipeline

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V1 | Stages from events | Seed `northvale-hie`: import, research, ICP 1, hypothesis; run the watcher | Opportunity opened at `target_identified`, moved to `hypothesis_formed`; one history entry per stage, system actor, the source event | US1 AS1, FR-003, FR-006 |
| V2 | Skipped stages | Mark an Offer 1 workshop held with no booking event seen | Opportunity at `session_held`; the skipped stages written as `inferred` | US1 AS2, edge case |
| V3 | Qualified guard | Move to `qualified` with the SQL rule unmet | Refused `sql_not_met` with the unmet conditions | US1 AS3, FR-005 |
| V4 | Closing needs a reason | Move to `lost` without, then with, a reason from the list | First refused `reason_required`; then closed, outcome recorded, `outcome.recorded` published | US1 AS4, FR-004 |
| V5 | No invented value | Read and export any opportunity | No value, forecast or probability; a value without buyer-confirmed evidence is refused `evidence_not_buyer_confirmed` | US1 AS5, FR-008 |
| V6 | Value rights | Record a value as Sales and service lead; read as operator and as executive | Recorded as a version; hidden from the operator in JSON and CSV; shown to the executive | Clarification 5, R-04 |
| V7 | AI and system refused | An AI or system actor moves to `proposal`, closes, or records a value | Refused `human_required`, audited | US1 AS6, FR-009 |
| V8 | Correction does not move back | Workshop held, then `workshop.no_show` | Stage unchanged; flag `trigger_corrected`; the owner may move back with a reason | US1 AS7, FR-007 |
| V9 | Excluded account | `helixbio` events | No opportunity opened by the system; a person may open one only as `disqualified` | Edge case, FR-003 |
| V10 | Replay is idempotent | Reset nothing; run the watcher twice; rerun from a copy of the cursor | No duplicate history entries | R-02 |
| V11 | Go-live backfill | Existing accounts before `go_live_at`; first watcher run | One opportunity per non-excluded account; history entries marked `backfilled` | FR-041 |

### Outcomes, feedback and qualification events

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V12 | Won with hypotheses | Move `proposal` → `won`, naming a validated hypothesis | Outcome kept; hypothesis status unchanged; the outcome is listed on the hypothesis | US3 AS1–2, FR-019 |
| V13 | Deferred | `metro-health-partners` deferred, `no_economic_buyer`, with a revisit date | Kept; nothing is sent on the date | US3 AS3 |
| V14 | Qualification events | Confirm a fact, change a rule result, record a scoping call | One `qualification_event` each, with the old and new status | US3 AS4, FR-021 |
| V15 | Feedback checks | Feedback with patient-like text or "AI-ready" | Refused `phi_guard` / `restricted_phrase` | US3 AS5, FR-022 |

### Experiments

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V16 | Seeded experiment | Fresh install; list experiments | `offer1-two-week-validation` with phases, targets and four criteria labelled hypothesis; script "input required" | US2 AS1, FR-011 |
| V17 | Four sessions | Cohort with 4 held Offer 1 workshops; read the evaluation; decide `pass` | `sessions_held` not met (4 of 5) with record ids; `pass` refused `pass_bar_not_met` | US2 AS2, SC-002 |
| V18 | Incomplete findings | 5 held, 2 without finalised findings | `delay_and_owner` incomplete; `pass` refused `pass_bar_incomplete`; `inconclusive` accepted | US2 AS3, FR-014 |
| V19 | Pass by a person | All criteria met; the Sales and service lead decides `pass` | Kept with the counts at that moment and the rationale; `experiment.decided` | US2 AS4 |
| V20 | Fallback | `fail` with `prioritise_offer6_icp2` | Recorded; no rule, ICP, routing or offer changed | US2 AS5, FR-016 |
| V21 | Suppressed cohort contact | Add `pat.unsubscribed@example.org`'s contact | Shown not contactable; not counted towards the target or the attempts | US2 AS6, SC-010 |
| V22 | Decision rights | An operator, an AI actor and a system actor decide | Refused (`403`, `human_required`); audited | US2 AS7, clarification 3 |
| V23 | Pass bar change | Change a threshold after the contact phase starts, without a reason, then with one | First refused; then a revision is kept with the earlier version | FR-017 |

### Analytics and reports

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V24 | Funnels reconcile | Load the fixed event set; ingest; read the three funnels | Every step equals the independent recount from the owning records; 0 differences | US4 AS1, SC-001 |
| V25 | Targets beside actuals | Read the Offer 1 booked→held conversion | Target 70 labelled hypothesis, with its review time; KPIs without a target show "to be provided" | US4 AS2, FR-027 |
| V26 | Filters | ICP 2, Offer 6, one month | Only matching accounts counted; the filters are echoed | US4 AS3, SC-004 |
| V27 | Offer 5 separate | Downloads that later lead to an Offer 1 request | Counted in the Offer 5 funnel; never qualified; once in Offer 1 "requested" | US4 AS4, FR-025 |
| V28 | Empty and zero | An empty period; a step with a zero denominator | `no_data`; `not_applicable` | US4 AS5, FR-028 |
| V29 | Update a target | Record a measured value as a target manager; as an operator | New version, earlier kept, audited; the operator is refused | US4 AS6 |
| V30 | Operations | Effort, AI cost, replies, capacity in the fixed set | Hours per workshop, cost per held session, median response hours and capacity used match the recount | FR-029 |
| V31 | Reports | Run the eight reports; save a copy; export CSV | Loss and deferral reasons sum to the closed count; the copy is the caller's; the CSV matches the screen without addresses or value columns for non-holders | US5, FR-031–033 |
| V32 | Refresh | `POST /analytics/refresh` after new events | `computedAt` advances; the new facts are counted | FR-030 |
| V33 | Performance | 500 accounts, one year of synthetic facts | Every KPI read under 5 seconds | SC-009 |

### CRM

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V34 | CRM off | Stage changes with `CRM_PROVIDER=none` | 0 CRM calls; no `crm_push` rows | US6 AS1, SC-007 |
| V35 | CRM fake | Stage changes with `fake` | One push per change with only name, reference, stage, time, reason and value; `crm_ref` stored | US6 AS2, FR-035 |
| V36 | CRM outage | The fake fails | Stage changes succeed; retries; `failed` after 8 attempts, audited and listed | US6 AS3, FR-037 |
| V37 | No pull | Change data in the fake | Nothing applied to the engine | US6 AS4, FR-036 |

### Cross-cutting

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V38 | Scenario A and B over HTTP | Drive both accounts through their events | Stages reach `session_held` then `qualified` or `deferred`; their funnels reconcile | SC-006 |
| V39 | Read-only executive | Executive reads the pipeline, experiments and analytics, then tries each write | Reads succeed; every write is `403` and audited | FR-038 |
| V40 | Audit coverage | Every write route | One audit record each; refusals audited | FR-039 |

## As built

- **V-to-test mapping**: V1, V2, V8 to V11 `apps/api/test/pipeline-watcher.int.test.ts`; V3 to V7 `pipeline-moves.int.test.ts`; V12 to V15 `pipeline-outcomes.int.test.ts`; V16 to V23 `experiments.int.test.ts`; V24 to V30 `analytics-reconcile.int.test.ts`; V31 `analytics-reports.int.test.ts`; V32 `analytics-ingest.int.test.ts`; V33 `pipeline-perf.int.test.ts`; V34 to V37 `pipeline-crm.int.test.ts`; V38 and V39 `pipeline-scenarios.int.test.ts`; V40 `audit-coverage.int.test.ts` and `pipeline-rbac-audit.int.test.ts`.
- **Optional environment variables**: `CRM_PROVIDER` (`none` by default, `fake`), `CRM_MAX_ATTEMPTS` (8), `PIPELINE_WATCH_EVERY_SECONDS` (30) and `ANALYTICS_INGEST_EVERY_SECONDS` (60).
- The reconciliation (V24) recounts every funnel step except "invited" (an accepted invitation is an event, with no owning record in this feature) and "proposal" and "won" (the fixture has none) straight from the owning tables.
