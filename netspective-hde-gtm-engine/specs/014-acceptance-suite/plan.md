# Implementation Plan: Cross-feature Acceptance Suite

**Branch**: `014-acceptance-suite` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/014-acceptance-suite/spec.md`. The plan input from the runbook (section 21) asks for tests only: Scenarios A to G of `docs/context/04-acceptance-scenarios.md` over synthetic fixtures and fake providers, a guardrail regression suite (claim linter, PHI detector and prompt-injection corpora; suppression, SQL rule, routing and capacity matrices), running in CI and blocking merge, with any failing behaviour recorded as a bug against the owning feature.

## Summary

Add a fourth test project, `acceptance`, that plays the seven canonical scenarios on the full composed API of features 001 to 012, replays the three guardrail corpora at the boundaries where content enters, and checks four decision matrices over their whole input space. A manifest ties every guardrail and rule to its owning feature and to the checks that cover it, so the suite reports what it does not cover. A required CI job runs it and uploads an owner-tagged failure report. No product code changes.

**Technical approach** (details in [research.md](research.md)):

- The scenarios drive `buildIdentityFixture()` over HTTP with per-role tokens and the existing harnesses for seeding (R-01).
- A `tests/acceptance/` tree holds `scenarios/`, `guardrails/`, `matrices/`, `support/` and `manifest.json` (R-03). Fixtures stay in `tests/fixtures/` and are read in place (R-04).
- Matrices are JSON with declared dimensions and a completeness test; evaluators call the real pure rules (R-05).
- A setup file makes any real network call fail and checks that nothing was sent (R-06); the fixture clock controls time (R-07).
- Owner tags in test names, a report script and a known-failures register with expiry give traceable, non-silent failures (R-08, R-09).
- A scope guard test fails if a product file changed (R-11), and a synthetic-only test scans fixtures (R-12).

## Technical Context

**Language/Version**: TypeScript (strict), Node.js as pinned in `.nvmrc`.

**Primary Dependencies**: Vitest (existing), the existing `apps/api/test-support` harnesses and fakes, `packages/domain` rules. No new runtime dependency. A JSON-schema check can use the existing `zod`.

**Storage**: None added. The scenarios use the in-memory SQLite fixture (ADR-015). Matrix, manifest and known-failure files are JSON in the repository.

**Testing**: the suite itself. Its support code (manifest, matrix completeness, known-failure expiry, scope guard, report script) has its own small tests so the checker cannot be wrong silently.

**Target Platform**: the same CI runner as the other jobs; runs locally with `pnpm test:acceptance`.

**Project Type**: tests, fixtures, tools and CI configuration inside the existing monorepo.

**Performance Goals**: the whole suite finishes within 15 minutes in CI (hypothesis, measured in the first run and revised).

**Constraints**: no product behaviour change (FR-026); synthetic data only (FR-027); no real network, provider, credential or model call (FR-028); repeatable and order-independent (FR-023); every failure names its owning feature and requirement (FR-021).

**Scale/Scope**: 7 scenarios (about 10 to 15 steps each), 3 corpora (existing files), 4 matrices, one manifest, one report script, one CI job.

## Constitution Check

*GATE: passes before research; re-checked after design.*

| Principle | Result |
|---|---|
| I, II, III Evidence, buyer-confirmed, provenance | Scenarios A and B assert the separation of observed and inferred, buyer-confirmed only by a person, and the trace to evidence. |
| IV Non-PHI by default | Scenario D and the PHI corpus are the regression check; a fixture scan keeps the repository clean. |
| V No unsupported claims | Scenario E and the claim corpus. |
| VI, VII ICP focus, buyer value | Routing matrix (excluded organisations never prioritised). |
| VIII Human approval | Scenarios A to C and F assert approval gates and that nothing is sent. |
| IX Deterministic rules | The four matrices test the rules as plain code; no model is called. |
| X, XI Structured outputs, untrusted input | The injection corpus, with a model scripted to obey. |
| XII Explainable recommendations | Scenarios assert the explanation text and rule names. |
| XIII Capacity | Capacity matrix and Scenario G. |
| XIV Privacy | Suppression matrix, erasure and the PHI entry points. |
| XV Provider independence | Only fakes are used; real calls fail the test. |
| XVI Modular monolith | The suite uses public entry points (HTTP and domain exports), not another module's tables. |
| XVII Test before autonomous action | This feature is the principle's gate: scenarios A to G green before MVP. |
| XVIII Hypotheses labelled | Time budget and expiry are labelled hypotheses; analytics scenarios assert labels. |
| Engineering standards, security baseline | Strict TypeScript, lint and format; the suite asserts audit events for the state changes it plays. |
| Quality gates | The new job is required; domain coverage of 80% is unaffected (tests only). |
| Data handling in the repository | Synthetic only, scanned by a test. |

**Post-design re-check**: unchanged. No violation; the Complexity Tracking table is empty.

## Project Structure

### Documentation (this feature)

```text
specs/014-acceptance-suite/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── acceptance-suite.md
├── checklists/requirements.md
└── tasks.md              # created by /speckit-tasks
```

### Source Code (repository root)

```text
tests/acceptance/
├── manifest.json                  # every guardrail and rule: owner, kind, covering checks
├── known-failures.json            # ticket and expiry for an accepted failing check
├── scenarios/
│   ├── a-icp1-offer1.acc.test.ts
│   ├── b-icp2-offer6.acc.test.ts
│   ├── c-offer5-lead-magnet.acc.test.ts
│   ├── d-phi-boundary.acc.test.ts
│   ├── e-claims-governance.acc.test.ts
│   ├── f-suppression.acc.test.ts
│   └── g-capacity.acc.test.ts
├── guardrails/
│   ├── claims-corpus.acc.test.ts
│   ├── phi-corpus.acc.test.ts
│   └── injection-corpus.acc.test.ts
├── matrices/
│   ├── suppression.json
│   ├── sql-rule.json
│   ├── routing.json
│   ├── capacity.json
│   └── matrices.acc.test.ts
├── support/
│   ├── setup.ts                   # no-network guard, clock, per-scenario sent and model checks
│   ├── stack.ts                   # fresh composed fixture and role tokens
│   ├── owner.ts                   # owner tags and known-failure helper
│   ├── matrix.ts                  # cross-product completeness
│   └── schemas.ts                 # manifest, matrix and known-failure schemas
├── coverage.acc.test.ts           # manifest coverage, unchecked list, expired known failures
├── scope.acc.test.ts              # no product file changed
└── synthetic.acc.test.ts          # fixtures are synthetic
tools/acceptance-report.mjs        # owner-tagged failure report from the JSON results
tests/fixtures/                    # unchanged, plus new fixtures only where a scenario has none
vitest.config.ts                   # + the `acceptance` project (and excludes `*.acc.test.ts` elsewhere)
package.json                       # + test:acceptance and acceptance:report scripts
.github/workflows/ci.yml           # + the required `acceptance` job
docs/adr/ADR-028-acceptance-suite.md
```

**Structure Decision**: one new top-level `tests/acceptance/` tree, because the suite crosses `apps/api` and `packages/domain`. The only edits outside tests, tools, docs and CI are the Vitest project entry and two package scripts, both test configuration. Product source is untouched and a test enforces that.

## Phases

| Phase | Content |
|---|---|
| 1 Setup | `acceptance` project, scripts, setup file, stack helper, owner helper, CI job skeleton, schemas. |
| 2 Foundations | Manifest, matrix completeness, known-failure expiry, scope guard, synthetic-fixture scan, report script, each with its own tests. |
| 3 Scenarios A to C (P1) | Composed scenarios over features 002 to 012, reusing the harnesses. |
| 4 Scenarios D to G (P1) | PHI, claims, suppression and capacity end to end. |
| 5 Guardrail corpora (P1) | Claims, PHI (every entry point) and injection replay with rule-id and reached assertions. |
| 6 Matrices (P1) | Four matrices with dimensions from the owning specs. |
| 7 CI and report (P1, P2) | Required job, artifacts, report on failure, shuffled run, budget measurement. |
| 8 Polish | ADR-028, quickstart and open-questions update, the first coverage report and any bug tickets it implies. |

## Complexity Tracking

No constitution violations.
