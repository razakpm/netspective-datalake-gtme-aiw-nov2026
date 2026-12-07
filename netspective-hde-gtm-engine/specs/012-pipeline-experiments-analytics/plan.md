# Implementation Plan: Pipeline, Experiments and Analytics

**Branch**: `012-pipeline-experiments-analytics` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/012-pipeline-experiments-analytics/spec.md` (clarified 2026-12-04). The plan input from the runbook asks for:

- modules `opportunities` and `analytics`;
- tables `opportunity`, `opportunity_stage_history`, `outcome`, `feedback`, `qualification_event`, `experiment`, `experiment_observation` and `kpi_target` (value, status hypothesis|measured|replaced, reviewed_at);
- analytics via SQL views refreshed by a job, with no warehouse;
- an optional CRMProvider adapter (HubSpot or Salesforce chosen later, fake in tests);
- the endpoints `GET /v1/opportunities`, `POST /v1/opportunities/{id}/stage`, `GET /v1/analytics/offers`, `GET /v1/analytics/qualification` and `/v1/experiments`;
- the events `opportunity.created`, `opportunity.stage_changed`, `outcome.recorded` and `proposal.sent`.

## Summary

The feature has four parts:

- **Pipeline.** A pipeline of one open opportunity per account. Stages up to "scoping" advance by themselves, forward only, from the owning features' events. People move to "proposal", close (won, lost, deferred, disqualified) or move back, always with a reason, and closing records an outcome. The engine never computes a value or probability. A buyer-confirmed commercial value is recorded and seen only by holders of a restricted right.
- **Experiments.** The seeded Offer 1 two-week validation counts its four pass-bar criteria from the owning records. Each criterion is met, not met or incomplete, and only a person with the restricted decision right records the decision. "Pass" is refused unless every criterion is met.
- **Analytics.** Six KPI groups and eight saved reports. They are computed from a fact ledger built from the outbox, with targets beside actuals and filters by period, ICP and offer. Every funnel number reconciles with an independent recount in tests.
- **CRM.** An optional, push-only sync behind `CrmProvider`, off by default.

**Technical approach** (details in [research.md](research.md)): the architecture of features 001 to 011.

- `opportunities` (existing, with feature 008's scope requests) and `analytics` (an empty stub until now) hold the behaviour.
- Pure rules live in `packages/domain/src/{pipeline,experiments,analytics}`.
- Storage is interim SQLite behind `Tx` (ADR-015), with migration `0034_pipeline_analytics.sql`.
- Audit is written in the same transaction as every change.
- Outbox events carry identifiers only.
- Two cursor jobs over the outbox (`opportunities.watch`, `analytics.ingest`) and a CRM push job, run by the job service.

**Important decisions and departures**

1. **Views over a fact ledger.** SQLite has no materialised views, and modules must not read each other's tables. So the "SQL views refreshed by a job" are **views over an analytics-owned fact ledger** that a cursor job fills from the outbox, about a minute behind, with replay as the backfill (R-08).
2. **Stages advance from the outbox.** Stages move by a **cursor watcher over the outbox**, as in features 010 and 011, because no dispatcher runs in the process (ADR-023) (R-02).
3. **Two new identifier-only events** from owning modules: `scoping_call.recorded` (feature 008) and `workshop.no_show` (feature 007). Without them, scoping and corrections would need polling of other modules' tables (R-13).
4. **The delay-and-owner criterion counts per held session, not per participant.** Workshop findings are kept per session, and the spec's edge case is updated (R-07).
5. **No real CRM adapter is built.** Only the interface and a fake exist, and the choice is left to an ADR (open question #15) (R-12).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Fastify 5, Zod 4, `node:sqlite` via `@gtm/db`, uuid v7, Next.js and React for the screens. **No new dependency.** CSV is written by a small escaping helper.

**Storage**:

- Interim SQLite (ADR-015).
- Migration `0034_pipeline_analytics.sql`: 19 tables and 4 views (see [data-model.md](data-model.md)).
- Append-only and fixed-column triggers.
- Every column in `COLUMN_CLASSIFICATION`; `opportunity_value` is `confidential_commercial`.
- Nothing is deleted.

**Testing**: Vitest.

- **Table tests:** the stage mapping, `canMove`, the pass-bar counting and evaluation, `canDecide`, the KPI arithmetic and the report definitions.
- **Integration tests through the real services:**
  - the watcher (every event kind, replay, backfill, flags);
  - stage moves;
  - outcomes, values, feedback and qualification events;
  - experiments;
  - ingestion with an **independent recount** of every funnel step over fixed synthetic event sets;
  - filters, targets, reports and CSV;
  - CRM: off, fake, outage, retry.
- **Contract tests** for all 26 operations.
- **Audit coverage** for every write route.
- **Screen tests.**
- **A scenario test over HTTP** for Scenarios A and B.

**Target Platform**: Linux (same containers). The worker runs:

| Job | Interval |
|---|---|
| `opportunities.watch` | 30 s |
| `analytics.ingest` | 60 s |
| `crm.push` | 60 s, only when a provider is configured |

**Project Type**: Web application, modular monolith (`apps/api`, `apps/web`, `packages/*`).

**Performance Goals**:

- A stage moves within about a minute of the triggering event.
- The analytics ledger is at most about a minute behind (FR-030 asks for hourly).
- Every KPI and report reads under 5 seconds over one year of synthetic data for 500 accounts (SC-009).
- The Sales and service lead reads the experiment's status and decides in under five minutes (SC-008).

**Constraints**:

- No model call anywhere in this feature.
- No deal value, forecast, weighted pipeline or probability.
- The commercial value is buyer-confirmed, person-entered and right-gated.
- Experiment decisions and stage moves beyond the automatic ones are made by people only.
- "Pass" is refused unless every criterion is met.
- The CRM is push-only and off by default.
- Events and audit records carry identifiers and codes only.
- Exports never contain contact addresses, patient-like data or claim text.

**Scale/Scope**:

- Hundreds of accounts; 1 migration with 19 tables and 4 views.
- 26 operations over 23 paths.
- 5 new events, plus 2 from owning modules.
- 10 permissions (4 restricted).
- 1 provider interface with a fake.
- 3 jobs.
- 4 screens: pipeline, opportunity detail, experiments, analytics and reports.

The numeric defaults and lists are hypotheses in `pipeline-stages-1`, `analytics-kpis-1`, the experiment seed, research R-02 to R-11 and open question #61:

- the stage mapping;
- the reason lists;
- the KPI definitions;
- the report list;
- the pass-bar counting rules;
- the CRM retry count;
- the role mapping.

## Constitution Check

*GATE: passes before research; re-checked after Phase 1 design (end of section).*

| # | Principle | Plan response | Status |
|---|---|---|---|
| I | Evidence before inference | Every stage entry cites its source event or a person's reason. Every KPI and criterion lists the record ids it counted. A commercial value needs a buyer-confirmed evidence reference. | Pass |
| II | Buyer-confirmed vs assumption | The value is buyer-confirmed only. Feedback carries its evidence status. The funding criterion's "plausible" (confirmed or hypothesised) is labelled and never feeds qualification. | Pass |
| III | Provenance | History rows record mode, actor and source event. Facts keep their source event id. Experiment decisions keep the counts at the moment of decision. | Pass |
| IV | Non-PHI by default | Every free text (notes, feedback, observations, rationale) passes the PHI guard. Facts and events hold identifiers and codes only. | Pass |
| V | No unsupported claims | The restricted-phrase checker runs on every free text. No price is held except the buyer-confirmed value field. | Pass |
| VI | ICP focus | The system never opens an opportunity for an excluded or on-hold account. A fit that turns excluded flags the owner. | Pass |
| VII | Buyer value before volume | Deferred, disqualified and "do nothing" outcomes are first-class with reasons. Funnels never count a download as qualified. | Pass |
| VIII | Human approval | Closing, proposal, backward moves, values, experiment decisions and target changes are made by people. AI and system actors are refused. | Pass |
| IX | Deterministic rules | The stage mapping, `canMove`, the pass-bar counting, `canDecide` and the KPI arithmetic are pure, versioned and table-tested. | Pass |
| X | Structured AI outputs | No AI output is involved. | N/A |
| XI | Untrusted input | Free texts are data, checked and length-bounded. Nothing is pulled from the CRM. | Pass |
| XII | Explainable | Every figure has a definition and drill-down ids. Every criterion state lists what is missing. | Pass |
| XIII | Capacity first-class | Capacity used against each offer's limit is an operations KPI, read from feature 005. | Pass |
| XIV | Privacy | Suppressed and unsubscribed contacts never count as attempts. Exports drop contact addresses. The value is hidden without the right. | Pass |
| XV | Provider independence | `CrmProvider` is an interface with a fake. No vendor is chosen. | Pass |
| XVI | Modular monolith | `analytics` may import `opportunities`, never the reverse. Both read others through public indexes. `intent` stays a leaf (NBA decisions arrive as events). | Pass |
| XVII | Test before autonomous action | The automatic stage moves are table- and replay-tested before the watcher runs. Reconciliation tests come first for analytics. | Pass |
| XVIII | Hypotheses labelled | Targets carry a status. The stage mapping, the KPI definitions, the pass bar, the reason lists and the role mapping are labelled hypotheses. | Pass |
| Eng. standards | Strict TS, forward-only migrations, idempotent handlers, correlation IDs | Every cursor job is replayable, and rows are unique on the source event. | Pass |
| Security baseline | RBAC, audit every change | 10 permissions, 4 restricted. Every write and refusal is audited. | Pass |
| Quality gates | clarify ✔, analyze, converge; 80% coverage on `packages/domain` | The new pure code is table-tested. | Pass |

**Gate result (pre-research)**: PASS, with the departures listed in Complexity Tracking.

**Post-design re-check**: PASS. Items for confirmation (open question #61):

- the stage mapping;
- the reason lists;
- the KPI definitions and report list;
- the per-session delay-and-owner count;
- the role mapping;
- the CRM choice.

## Project Structure

### Documentation (this feature)

```text
specs/012-pipeline-experiments-analytics/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R-01 to R-15
├── data-model.md        # Phase 1: tables, views, typed values, states, events, permissions
├── quickstart.md        # Phase 1: run and validation guide (V1 to V40)
├── contracts/
│   └── pipeline.openapi.yaml
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/domain/src/pipeline/
├── stages.ts             # the 16 stages, order, closing set, reason lists
├── mapping.ts            # pipeline-stages-1: event → target stage
├── advance.ts            # advance(current, target) → history entries (auto + inferred)
├── move.ts               # canMove(from, to, facts, actor)
└── index.ts
packages/domain/src/experiments/
├── design.ts             # ExperimentDesignSchema, PassBarSchema, the offer1-two-week-validation seed
├── count.ts              # countCriteria(snapshot, passBar, window)
├── evaluate.ts           # evaluatePassBar → met | not_met | incomplete
├── decide.ts             # canDecide(decision, evaluation, actor)
└── index.ts
packages/domain/src/analytics/
├── kpis.ts               # analytics-kpis-1: fact kinds, funnel steps, definitions
├── figures.ts            # conversion, medians, business days, no_data / not_applicable
├── reports.ts            # the eight report definitions
├── targets.ts            # seeded targets
├── csv.ts                # escaping CSV writer
└── index.ts
packages/domain/src/events/feature012.ts      # + scoping_call.recorded (feature008.ts), workshop.no_show (feature007.ts)
packages/providers/src/interfaces/crm.ts
packages/providers/src/fakes/crm.ts
packages/db/migrations-sqlite/0034_pipeline_analytics.sql
apps/api/src/modules/opportunities/            # existing (scope requests) +
├── pipeline.ts           # opportunities, stage moves, guards, value
├── outcomes.ts           # outcomes, feedback, qualification events
├── watcher.ts            # opportunities.watch: outbox cursor → stages, qualification events
├── crm-sync.ts           # crm_push queue and the crm.push job
├── pipeline-read.ts      # public reads for analytics and the web (incl. outcomes by hypothesis)
└── pipeline-routes.ts
apps/api/src/modules/analytics/
├── index.ts
├── experiments.ts        # experiments, cohort, observations, revisions, decisions
├── experiment-snapshot.ts# reads owning modules into the counting snapshot
├── ingest.ts             # analytics.ingest: outbox cursor → analytics_fact / analytics_account
├── kpis.ts               # queries over the views, operations reads, targets
├── reports.ts            # saved reports, run, copies
└── routes.ts
apps/api/src/pipeline-stack.ts                 # composition beside the other stacks
apps/api/src/worker/pipeline-handlers.ts
apps/web/src/lib/pipeline-api.ts
apps/web/src/app/pipeline/{page.tsx,pipeline-board.tsx}
apps/web/src/app/pipeline/[id]/{page.tsx,opportunity-view.tsx}
apps/web/src/app/experiments/{page.tsx,[id]/page.tsx,experiment-view.tsx}
apps/web/src/app/analytics/{page.tsx,kpi-view.tsx,reports.tsx}
tests/fixtures/analytics/                      # fixed synthetic event sets for reconciliation
docs/adr/ADR-026-pipeline-experiments-analytics.md
```

**Structure Decision**:

- The pipeline, outcomes and CRM sync extend the existing `opportunities` module.
- Experiments, the ledger, KPIs and reports fill the `analytics` stub.
- Pure rules live in three domain folders.
- Composition is in `pipeline-stack.ts`.
- Small read-only exports are added to `workshops`, `qualification`, `hypotheses`, `contacts`, `icp`, `offers`, `campaigns`, `signals` and `providers` where none exists. Their intent-read files from feature 011 are reused where they fit.

## Complexity Tracking

| Departure | Why needed | Simpler alternative rejected because |
|---|---|---|
| A fact ledger with views over it, filled by a cursor job | SQLite has no materialised views. Modules must not read each other's tables. A ledger keyed by event id cannot double-count, and replay rebuilds it. | Views over other modules' tables would couple every schema to analytics. Nightly snapshots would not reconcile mid-day. |
| Cursor watcher over the outbox for stages | No dispatcher runs in the process (ADR-023). A cursor is replayable and idempotent, and gives the go-live backfill for free. | Owning modules calling `opportunities` would create import cycles. |
| Two new events in owning modules | Scoping calls and no-shows had no event. | Polling other modules' tables breaks the boundaries. |
| `opportunity_value` despite earlier "no amount" columns | The spec allows a buyer-confirmed value, entered by a person with evidence. It is classified confidential and right-gated. | Leaving it out would contradict US1 and FR-008. |
| Per-session delay-and-owner count | Findings are recorded per workshop session. | Per-participant counting needs data the workshops feature does not hold. |
