# Implementation Plan: Intent Assessment and Next Best Action

**Branch**: `011-intent-next-best-action` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/011-intent-next-best-action/spec.md` (clarified 2026-12-04). Plan input from the runbook's Feature 011 entry: module `intent`; tables `intent_assessment`, `next_best_action`, `nba_decision`; a pure `allowedActions(state)` with exhaustive tests; AI contracts IntentAssessment and NextBestAction; re-evaluation on domain events; an NBA queue and a panel on the account workspace.

## Summary

Give every account one explainable intent assessment and at most one open next best action. The assessment is **assembled by fixed rules** from the records other features own (ICP fit, signals, hypotheses, offers and capacity, routing, workshops, qualification, engagement, suppression). A **pure, versioned `allowedActions(state)`** decides which of the 15 actions are allowed and names the rule that removed each of the others; the GTM Reasoning Agent (off by default) may only choose and explain among the allowed actions, and a fixed fallback order chooses when it is off or its output is refused. People accept, reject (with a reason) or snooze; accepting never sends or changes anything elsewhere. Accounts are re-evaluated when relevant events arrive (a cursor watcher over the outbox, batched per account) and nightly (expiry, snoozes, go-live evaluation).

Technical approach (details in [research.md](research.md)): the architecture of features 001 to 010. Behaviour lands in the existing stub module `apps/api/src/modules/intent`; pure rules in `packages/domain/src/intent`; versioned rule data `intent-rules-1`; two AI contracts; interim SQLite behind `Tx` (ADR-015) with migration `0033_intent.sql`; audit in the same transaction as every change; identifier-only outbox events; the job service for the watcher, evaluations and the nightly run.

**Important decisions and departures**: (1) the assessment's facts are never set by a model: the `IntentAssessment` contract is the strict shape of the rule-built record (and the data block given to the assistant), not a model output (R-02); (2) offer actions reuse feature 006's routing context and eligibility (capacity, suppression, consent, ICP, rule precedence) rather than a second implementation (R-05); (3) no dispatcher runs in the process (ADR-023), so re-evaluation is a **cursor watcher over the outbox**, like feature 010's projector, with per-account batching (R-08); (4) `intent` is a leaf module: it reads others only through their public indexes and nothing imports it (R-01); (5) one open action per account is enforced by a partial unique index, so concurrent evaluations cannot create two (R-09).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Fastify 5, Zod 4, `node:sqlite` via `@gtm/db`, uuid v7, Next.js / React for the screens. **No new dependency.**

**Storage**: interim SQLite (ADR-015); migration `0033_intent.sql` (5 tables); append-only and fixed-column triggers as in [data-model.md](data-model.md); every column in `COLUMN_CLASSIFICATION`. All versions kept with no deletion (clarified 2026-12-04).

**Testing**: Vitest. Exhaustive table tests for `allowedActions` (every rule, every action, near-misses, the confidence gate, the five synthetic accounts, Scenario G), the confidence band, the buying stage, urgency and expiry, the fallback order, the reject cooldown and the output verifier; integration tests through the real services for assessment building, evaluation, the assistant (fake model), decisions, supersession, the watcher and the nightly run; contract tests for every operation; audit coverage for every write route; screen tests; a scenario test over HTTP for the acceptance criteria.

**Target Platform**: Linux (same containers). The worker runs `intent.watch`, `intent.evaluate` and `intent.nightly`.

**Project Type**: Web application, modular monolith (`apps/api`, `apps/web`, `packages/*`).

**Performance Goals**: an evaluation completes in under one second without the assistant (rules only); a change that removes an open action from the allowed set supersedes it within one minute (the watcher runs every 30 seconds and evaluation follows each tick after 10 seconds of batching, so about 40 seconds at worst; hypotheses) (SC-006); the nightly run handles thousands of accounts in minutes; an operator reads and decides an action in under two minutes (SC-009).

**Constraints**: no model call in the assessment's facts, the confidence band, the buying stage, the allowed actions, urgency, expiry or the fallback; the assistant chooses only from the allowed set and its explanation passes the claims and PHI checks; accepting never sends, books, suppresses or changes a qualification; AI and system actors cannot decide; identifiers and codes only in events and audit records.

**Scale/Scope**: hundreds of accounts; 1 migration with 5 tables; 7 operations over 7 paths; 5 events; 3 permissions (1 restricted); 2 AI contracts and 1 prompt; 2 screens (queue, account panel).

Numeric defaults (confidence thresholds, urgency review days, the 30-day reject cooldown and snooze limit, the watcher interval, the secondary score) are hypotheses in `intent-rules-1`, research R-03 to R-07 and open question #60.

## Constitution Check

*GATE: passes before research; re-checked after Phase 1 design (end of section).*

| # | Principle | Plan response | Status |
|---|---|---|---|
| I | Evidence before inference | Every dimension cites its source records; an action without an evidence reference that resolves to a supplied record is refused (schema and verifier). | Pass |
| II | Buyer-confirmed vs assumption | Each dimension carries the owning record's evidence status; economic buyer and funding come only from confirmed qualification facts; repetition never upgrades. | Pass |
| III | Provenance | Assessments record input references and rule versions; actions record the allowed-action result, rule versions and, when assisted, model and prompt version. | Pass |
| IV | Non-PHI by default | Only identifiers, codes and short approved texts reach the assistant; the guard runs on the explanation and any free-text notes. | Pass |
| V | No unsupported claims | The assistant's explanation passes the feature 005 restricted-phrase checker; a hit falls back to the template. | Pass |
| VI | ICP focus | Excluded and on-hold ICP fits remove every outreach, offer, call, brief and scope action. | Pass |
| VII | Buyer value before volume | "Do nothing" is always allowed and is the fallback's last resort; low confidence allows only research, verify, enrich or do nothing. | Pass |
| VIII | Human approval | Accepting records a person's intent only; actions needing approval need `intent.approve`; AI and system actors cannot decide. | Pass |
| IX | Deterministic rules | `allowedActions`, the band, the stage, urgency, expiry and the fallback are pure, versioned, table-tested code. | Pass |
| X | Structured AI outputs | `next-best-action@1.0.0` strict, verified against the allowed set and supplied evidence; invalid output rejected and audited. | Pass |
| XI | Untrusted input | The assistant receives typed data blocks with no tools; evidence text is data. | Pass |
| XII | Explainable | Every action answers why this, why now, why this person and what would change it; removed actions list their rule. | Pass |
| XIII | Capacity first-class | Offer actions require feature 006's capacity status "room"; a full offer or one with no limit is removed (Scenario G). | Pass |
| XIV | Privacy | Suppressed, unsubscribed and non-permitted targets remove every contact action. | Pass |
| XV | Provider independence | The assistant goes through the existing LLM gateway; nothing vendor-specific. | Pass |
| XVI | Modular monolith | `intent` reads public indexes only and nothing imports it; no cycle; no new deployable. | Pass |
| XVII | Test before autonomous action | Exhaustive `allowedActions` tests and the acceptance scenario test come first. | Pass |
| XVIII | Hypotheses labelled | The rule set, thresholds, dates, score and role mapping are labelled hypotheses. | Pass |
| Eng. standards | strict TS, forward-only migrations, idempotent handlers, correlation IDs | Same; every job is idempotent by key. | Pass |
| Security baseline | RBAC, audit every change | 3 permissions, 1 restricted; every write and refusal audited. | Pass |
| Quality gates | clarify ✔, analyze, converge; 80% coverage on `packages/domain` | New pure code table-tested. | Pass |

**Gate result (pre-research)**: PASS, with the departures listed in Complexity Tracking.

**Post-design re-check**: PASS. Items for confirmation (open question #60): the rule set values, the approval mapping per action, the role mapping, and the watcher interval.

## Project Structure

### Documentation (this feature)

```text
specs/011-intent-next-best-action/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R-01 to R-14
├── data-model.md        # Phase 1: tables, typed values, states, events, permissions
├── quickstart.md        # Phase 1: run and validation guide (V1 to V30)
├── contracts/
│   └── intent.openapi.yaml
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/domain/src/intent/
├── actions.ts            # the 15 actions, their approval requirement and default owner role
├── state.ts              # IntentState: the typed facts allowedActions reads
├── allowed.ts            # allowedActions(state, rules) → { allowed, removed[{action, rule, facts}] }
├── confidence.ts         # confidenceBand(evidence, rules)
├── stage.ts              # buyingStage(state, rules)
├── urgency.ts            # urgency and review date
├── fallback.ts           # fallbackChoice(allowed, state, rules)
├── verify.ts             # verifyChoice(output, allowed, suppliedRefs)
├── cooldown.ts           # rejected-action cooldown
├── score.ts              # the secondary, filter-only score
├── rules.json            # intent-rules-1 (labelled hypotheses)
└── index.ts
packages/domain/src/events/feature011.ts
packages/ai-contracts/src/intent.ts           # IntentAssessmentSchema, NextBestActionSchema
packages/ai-contracts/src/prompts/gtm-reasoning.md
packages/db/migrations-sqlite/0033_intent.sql
apps/api/src/modules/intent/
├── index.ts
├── state-builder.ts      # reads the owning modules' public indexes into IntentState and the assessment
├── assessments.ts        # assessment versions
├── evaluate.ts           # one evaluation: assess → allowedActions → choose (assistant or fallback) → store
├── reasoning.ts          # the assistant call through the gateway
├── actions.ts            # queue, detail, decisions, supersession, "no longer allowed"
├── watcher.ts            # cursor over the outbox → accounts to re-evaluate (batched)
├── nightly.ts            # expiry, snoozes, go-live evaluation
└── routes.ts
apps/api/src/intent-stack.ts
apps/api/src/worker/intent-handlers.ts
apps/web/src/lib/intent-api.ts
apps/web/src/app/next-best-actions/{page.tsx,nba-queue.tsx}
apps/web/src/app/accounts/[id]/workspace/intent-panel.tsx
```

**Structure Decision**: the existing stub module `intent` holds the behaviour; pure rules in `packages/domain/src/intent`; composition in `intent-stack.ts` beside the other stacks.

## Complexity Tracking

| Departure | Why needed | Simpler alternative rejected because |
|---|---|---|
| Cursor watcher over the outbox for re-evaluation | No dispatcher runs in the process (ADR-023); a cursor is replayable and idempotent | Calling intent from every other module would make them import `intent` and create cycles |
| Reusing feature 006's routing context for offer actions | One source of truth for capacity, consent, suppression and routing precedence | Re-implementing offer eligibility here would let the two disagree (Scenario G must hold everywhere) |
| A partial unique index for one open action per account | Concurrent event and nightly evaluations must not create two open actions | A check in code alone races |
| The `IntentAssessment` contract describes a rule-built record | The constitution forbids a model setting facts; the contract still gives one validated shape to 012 and the assistant | A model-produced assessment would let inference set buyer-confirmed facts |
