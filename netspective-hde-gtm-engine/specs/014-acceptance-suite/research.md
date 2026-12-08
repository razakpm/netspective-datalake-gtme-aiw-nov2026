# Research: Cross-feature Acceptance Suite

Each entry: Decision, Rationale, Alternatives considered. Plan-level defaults are flagged **[Assumption]**; all numeric values are hypotheses until measured.

## R-01 One composed stack, driven over HTTP

- **Decision**: Scenarios run on `buildIdentityFixture()` (`apps/api/test-support/identity-fixture.ts`), the full in-memory API of features 001 to 012 with every fake provider, and drive it with `app.inject` and per-role bearer tokens. Existing per-feature harnesses (`content-harness`, `engagement-harness`, `intent-harness`, `pipeline-play` and others) are imported for seeding, not copied.
- **Rationale**: it is the same stack the audit-coverage test and the browser tests already use, so no new wiring exists to drift. HTTP is the real boundary: permissions, idempotency and audit apply.
- **Alternatives**: calling services directly (skips authorisation and audit, which the scenarios assert); a second hand-built stack (a copy that drifts); Playwright for every scenario (slow, and the screens were proved in feature 013).

## R-02 A separate `acceptance` test project, a separate CI job

- **Decision**: add a fourth Vitest project `acceptance` for `tests/acceptance/**/*.acc.test.ts`, excluded from `unit`, `integration` and `contracts`; a script `pnpm test:acceptance`; and a required CI job `acceptance` beside the others.
- **Rationale**: a distinct check named in the pull request is what "blocks merge" means (spec FR-020); it also lets the suite be timed against its 15-minute budget alone. The existing projects stay as they are.
- **Alternatives**: fold into `integration` (no separate signal, slower feedback); a nightly workflow only (does not block merge); put the files under `apps/api/test` (hides the suite as one more integration file).

## R-03 Location and layout

- **Decision**: `tests/acceptance/` at the engine root with `scenarios/`, `guardrails/`, `matrices/`, `support/` and a `manifest.json`. Fixtures stay in `tests/fixtures/`; this feature adds fixtures only where a scenario or matrix has none.
- **Rationale**: the suite crosses `apps/api` and `packages/domain`, so it belongs to neither. The fixtures directory is the project's single synthetic-data home (constitution, Data Handling).
- **Alternatives**: inside `apps/api` (the domain matrices would reach across packages); a new workspace package (a build and lint config for tests only).

## R-04 Corpora are replayed from where they live

- **Decision**: the claim corpus (`tests/fixtures/claims/corpus.json`, `content/restricted-text.json`), the PHI samples (`tests/fixtures/phi-samples`), the prompt-injection files (`tests/fixtures/prompt-injection`) and the routing corpus (`packages/domain/src/routing/corpus.json`) are read in place. Each sample is checked at the boundary where it matters, not only in the pure function: `lintText` and the content approval route for claims; `guardText`/`guardValue` plus the API body, upload, webhook, provider and model pre-flight entry points for PHI; the research gateway and the inbound reply path for injection.
- **Rationale**: the feature-level tests prove the function; this suite proves the guardrail still fires where content actually enters. A guard that is never reached is the false pass the edge cases name, so each check also asserts the reported rule ids.
- **Alternatives**: copying corpora (they would diverge); pure-function replay only (misses an entry point that stopped calling the guard).

## R-05 Matrices are data with declared dimensions

- **Decision**: each matrix is a JSON file `tests/acceptance/matrices/<name>.json` with `dimensions` (name and allowed values), `rows` (a value per dimension, `expect`, `reason`, owner spec and requirement) and optional `openQuestion` for a boundary the spec leaves open. A completeness test computes the cross product of the dimensions and fails when a combination has no row or has two. Evaluators call the real pure rules: `suppressionStatus`, `evaluateQualification`, routing `evaluate` and `capacityState` with `limitInForce` and `usageOf`.
- **Rationale**: a matrix that can be incomplete without anyone noticing is the failure FR-017 forbids. Rows as data are reviewable by the rule owners.
- **Alternatives**: hand-written `it` blocks per case (completeness cannot be checked); property-based generation (finds new cases but cannot say what the business expects, and the expected result is the point).
- **[Assumption]** Dimensions with continuous values (a count against a limit) use boundary values: below, at, above, zero, and a changed limit.

## R-06 Prove nothing real happens

- **Decision**: the acceptance setup file replaces `fetch`, `http.request` and `net.connect` with functions that fail the test, and asserts after each scenario that the fake email provider holds no sent message and the fake LLM received no prohibited content. A fake provider asked for something unscripted throws.
- **Rationale**: FR-028 and SC-006 require evidence of "nothing sent, nothing real", not a promise. A throwing network stub turns an accidental call into a named failure.
- **Alternatives**: trusting the fakes (silent default responses can hide a call); network sandboxing in CI only (does not protect a local run).

## R-07 Time is controlled

- **Decision**: scenarios use the fixture's `clock` (`fx.clock.now`) for business time, capacity periods and the five-business-day target, and the matrices pass the date in as a dimension. No test reads the real clock for a result.
- **Rationale**: FR-023. A weekly or monthly period or a session expiry that depends on the real date fails on a particular day of the month.
- **Alternatives**: fake timers globally (interferes with the in-process job runner); real clock with margins (flaky at boundaries).

## R-08 Owner tagging and the failure report

- **Decision**: every `describe` and `it` carries an owner tag in its name, `[008 FR-020]`, taken from `manifest.json`; a small reporter script `tools/acceptance-report.mjs` reads Vitest's JSON output and prints, per failure, the scenario step or sample id, expected and actual (redacted by the same guard), and the owning feature and requirement. The CI job runs it on failure and uploads the JSON and the report.
- **Rationale**: FR-021 and SC-007: a ticket can be written from the report alone. A naming convention and a script need no custom Vitest plugin.
- **Alternatives**: a custom Vitest reporter class (more code to maintain for the same output); ticket creation by CI (outward-facing and not asked for).

## R-09 Coverage report and known failures

- **Decision**: `manifest.json` lists every guardrail and deterministic rule of features 001 to 013 with `owner`, `kind` (corpus, matrix, scenario step or none), and the check ids that cover it. `tests/acceptance/coverage.acc.test.ts` fails when a listed rule has no check and `unchecked` entries are printed. `known-failures.json` holds `{id, ticket, owner, expires}`; a helper `knownFailure(id)` turns a failing check into a skipped-with-reason one until `expires`, and the coverage test fails on an expired entry.
- **Rationale**: FR-024 and FR-025. The register is data, so a new rule without a row shows up in review.
- **Alternatives**: deriving the rule list from code (cannot tell a guardrail from a helper); allowing `it.skip` with a comment (no expiry, easily forgotten).
- **[Assumption]** The first manifest is built by hand from the constitution's "Checked by" lines and the feature specs; the plan does not claim it is complete, and its gaps are the report's output.

## R-10 Repeatability and order independence

- **Decision**: each scenario builds a fresh fixture in `beforeEach`; the project runs with `sequence.shuffle` on, so CI runs the suite once in a shuffled order. The three-run repeat check is a local step listed in the quickstart; it is not a CI job.
- **Rationale**: SC-005. Fresh fixtures remove leftover state; shuffling exposes the hidden dependency the edge cases describe.
- **Alternatives**: one shared fixture per file (faster, but a scenario can then depend on another's leftovers); retries on failure (hides flakiness, which the spec counts as a defect).
- **[Assumption]** A fresh in-memory fixture costs about a second; 7 scenarios plus guardrail checks are expected within the 15-minute budget, to be measured in the first run.

## R-11 No product change, enforced

- **Decision**: a guard test `tests/acceptance/scope.acc.test.ts` reads the git diff against the merge base in CI and fails when a changed file is outside `tests/`, `tools/`, `specs/`, `docs/`, `.github/`, the Vitest config and package scripts. The first plan task records the allowed list.
- **Rationale**: FR-026 and SC-009 are otherwise a promise.
- **Alternatives**: review only (the point of the feature is that a rule is never changed to make a test pass); CODEOWNERS (no owner of "product code" to require).
- **[Assumption]** A real defect found by the suite is fixed in its own feature branch and pull request, never here.

## R-12 Synthetic-only fixtures

- **Decision**: a test runs the PHI guard over every fixture under `tests/fixtures` and `tests/acceptance` except the named prohibited-sample files, and fails on a match. Organisation and person values must use `.example`, `example.org` or the names in the acceptance document.
- **Rationale**: FR-027; constitution Data Handling. The prohibited-sample files are the only place such strings may live.
- **Alternatives**: a secret scanner only (does not know patient-like patterns).

## Open items carried to clarification

- The matrix dimensions for suppression (consent modes per jurisdiction, open question #10) and capacity (period boundaries, open questions #6 and #7) use the defaults the owning specs recorded; a boundary the specs leave open is recorded as an open-question number in the row, not decided here.
- Whether the 15-minute budget holds is measured in the first run and then revised.
