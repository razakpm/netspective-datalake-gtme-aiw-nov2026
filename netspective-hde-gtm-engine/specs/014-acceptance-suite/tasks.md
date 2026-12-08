---
description: "Task list for Feature 014 - Cross-feature Acceptance Suite"
---

# Tasks: Cross-feature Acceptance Suite

**Input**: Design documents from `/specs/014-acceptance-suite/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/acceptance-suite.md](contracts/acceptance-suite.md), [quickstart.md](quickstart.md)

**Tests**: This feature is tests. Its support code (manifest, matrix completeness, known-failure expiry, scope guard, synthetic scan, report script) is written test first, so the checker cannot be wrong silently.

## Progress notes (2026-12-08)

**Gates run locally**: `pnpm format`, `pnpm lint`, `pnpm typecheck` (includes `@gtm/acceptance`), `pnpm test` (264 tests, domain coverage 97% lines), `pnpm test:contracts` (264), `pnpm test:integration` (1271), `pnpm test:e2e` (68 passed, 1 skipped) and `CI=true pnpm test:acceptance` (26 files, 260 tests, 0 failing, about 23 s) all pass. `pnpm acceptance:repeat` gave identical results across three runs and a reseeded run.

**V-to-test mapping**: V1 to V8 `scenarios/a` to `g`; V2 and V3 inside A and B; V9 `guardrails/*-corpus`; V10 `matrices/matrices` and `matrices/override`; V11 `guardrails/negative-control`; V12 `pnpm acceptance:repeat` and `support/clock`; V13 `support/setup`; V14 `scope`; V15 `coverage`; V16 the `acceptance` job in `.github/workflows/ci.yml` (see quickstart).

**Findings**: none failing; five observations in `findings.md`. `known-failures.json` is empty.

**Scope**: no file under `apps/*/src` or `packages/*/src` changed (checked by `git status`; `scope.acc.test.ts` checks it against `origin/main` in CI).

**Convergence (T044, T045)**: owner tags are now checked against the owning spec; two step owners pointed at a non-existent 007 FR-040 and now name 007 FR-018 (Offer 1 findings, Scenario A) and 007 FR-022 (Offer 6 findings, Scenario B). The principle-level manifest entries were re-owned (approval gate 009 FR-021, evidence trace 003 FR-007, buyer-confirmed 003 FR-009, first-party engagement 010 FR-011, boundaries and dependency audit 001 FR-046). Each manifest entry lists the constitution principles it covers, and the coverage test fails if any of the 18 is unlisted. T046 (2026-12-08): after PR #36 merged, the maintainer added `acceptance` to the ruleset "Require status checks to pass" (id 29020942, active on the default branch, branches must be up to date); `gh api repos/{owner}/{repo}/rules/branches/main` lists `acceptance` as a required check. The quickstart command was changed to read the ruleset, since classic branch protection is not used. On its first GitHub run (PR #36) the job took 1m 0s.

**Not verified**: The scope guard's CI diff path only runs when `CI=true`; its path classification is tested locally. The corpora of features 001, 003 and 005 are replayed as they stand; the claim "every guardrail is listed" holds for the manifest's 16 entries, which is a judgement from the constitution, not a mechanical check.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[US#]**: spec user story (US1 scenarios A to G, US2 guardrail corpora, US3 decision matrices, US4 CI that blocks merge, US5 traceable failures and coverage, US6 repeatable, safe and tests-only)
- **Standard DoD** (applies to every task):
  - format, lint and typecheck pass, and the listed tests pass;
  - tests, fixtures, tools, docs, CI and test configuration only: no product source under `apps/*/src` or `packages/*/src` changes, and no rule, threshold, screen, contract, permission, migration or event is added or edited;
  - synthetic data only (the organisations and contacts of `docs/context/04-acceptance-scenarios.md`); every address uses `.example` or `example.org`;
  - no real network call, provider, credential or model call, and no message sent;
  - every `describe` and `it` begins with its owner tag `[feature requirement]`, for example `[008 FR-020]`;
  - a check that finds a product behaviour wrong is **not** fixed here: record it in `findings.md` with the owning feature and requirement, and mark the check as a known failure with a ticket and expiry (T045).
- The 15-minute budget, the 30-day known-failure expiry and the first manifest are **hypotheses** (spec Assumptions).
- Test files are `tests/acceptance/**/*.acc.test.ts`, run with `pnpm test:acceptance`; they are not part of the unit, integration or contracts projects.

## Path Conventions

New top-level `tests/acceptance/` (`scenarios/`, `guardrails/`, `matrices/`, `support/`) plus `tools/acceptance-report.mjs`. Fixtures stay in `tests/fixtures/`. Existing harnesses live in `apps/api/test-support/` and are imported, not copied. Edits outside those: `vitest.config.ts`, root `package.json` scripts, `eslint.config.js` and `.github/workflows/ci.yml`.

---

## Phase 1: Setup

- [X] T001 Add the `acceptance` project to `vitest.config.ts`: `include: ["tests/acceptance/**/*.acc.test.ts"]`, `setupFiles: ["tests/acceptance/support/setup.ts"]`, `sequence: { shuffle: true }`, `testTimeout: 60_000`, `hookTimeout: 120_000`, and `reporters` that also write `acceptance-results.json`. The existing projects need no change because `tests/` is outside their `{apps,packages,tools}` roots; add a comment saying so.
- [X] T002 Add scripts to the root `package.json`: `"test:acceptance": "vitest run --project acceptance"` and `"acceptance:report": "node tools/acceptance-report.mjs"`. Make `eslint.config.js` and a new `tests/acceptance/tsconfig.json` (extending `tsconfig.base.json`, strict, including `tests/acceptance` and `apps/api/test-support`) cover the new tree, and add a root script `typecheck:acceptance` run by `typecheck`.
- [X] T003 [P] Write `tests/acceptance/support/schemas.ts`: zod schemas for `manifest.json`, `matrices/<name>.json` (`dimensions`, `rows` of `{ values, expect, reason, openQuestion? }`) and `known-failures.json` (`{ id, ticket, owner, expires }`), exactly as in `contracts/acceptance-suite.md`; export the inferred types. Test: `tests/acceptance/support/schemas.acc.test.ts` accepts the examples of the contract and rejects a row naming an unknown field.
- [X] T004 [P] Write `tests/acceptance/support/owner.ts`: `owned(owner, title)` returns the tagged title `[feature requirement] title`, and `knownFailure(id)` reads `tests/acceptance/known-failures.json` and returns `{ skip: true, reason }` until `expires`, then throws. Test first in `tests/acceptance/support/owner.acc.test.ts` (tag format; a known failure skips before its expiry and throws after it; an unknown id returns `{ skip: false }`).
- [X] T005 Write `tests/acceptance/support/setup.ts` (the Vitest setup file): replace `globalThis.fetch`, `node:http`/`node:https` `request` and `node:net` `connect` with functions that throw `AcceptanceNetworkError` naming the host, except the loopback `app.inject` path that needs none; export `expectNothingSent(fx)` (the fake email provider's sent list is empty) and `expectNoProhibitedToModel(fx)` (the fake model's received content holds no guard match). Test in `tests/acceptance/support/setup.acc.test.ts`: a stray `fetch("https://x.example")` fails by name; an unscripted fake provider call throws.
- [X] T006 Write `tests/acceptance/support/stack.ts`: `freshStack()` calls `buildIdentityFixture()` from `apps/api/test-support/identity-fixture.ts`, creates one user per role (operator, research analyst, SME reviewer, service lead, campaign approver, administrator, executive) with `makeUser`, and returns `{ fx, as(role) }` where `as(role)` gives a function `(method, url, payload?, key?) => Promise<LightMyRequestResponse>` against `/api/v1`, with a generated Idempotency-Key. Fixes the clock at a Monday in a known week via `fx.clock.now`. Test in `tests/acceptance/support/stack.acc.test.ts`: two fresh stacks share no rows.

---

## Phase 2: Foundational (blocking)

- [X] T007 Write `tests/acceptance/support/matrix.ts` and its test first, `tests/acceptance/support/matrix.acc.test.ts`: `crossProduct(dimensions)` lists every combination; `checkMatrix(matrix)` returns `{ missing, duplicated, unknown }` and the test asserts that a matrix with a missing row, a duplicate row and a row with an unknown dimension value are each reported, and a complete one passes.
- [X] T008 [P] Write the initial `tests/acceptance/manifest.json` with an entry (`id`, `owner`, `kind`, `checks`) for each guardrail and deterministic rule named in the constitution's "Checked by" lines and the specs of features 001 to 013; set `kind: "none"` where no check exists yet. Test in `tests/acceptance/support/manifest.acc.test.ts`: the file validates against the schema of T003 and every entry has `owner`, `kind` and `checks`. Entries may have `kind: "planned"` until their check exists; resolving each `checks` id to a real file is done later in T032, so this test passes from the start.
- [X] T009 [P] Write `tests/acceptance/known-failures.json` (`{ "failures": [] }`) and extend T004's test so an expired entry makes `knownFailure` throw with the ticket reference in the message.
- [X] T010 [P] Write `tools/acceptance-report.mjs`: read `acceptance-results.json` (Vitest JSON), and for each failing test print its id, title, owner tag, expected and actual (each passed through a minimal redactor that replaces any string matching the PHI patterns of `packages/domain/src/privacy/detectors.ts` with `[redacted]`), and the file; write `acceptance-report.txt`. Test first in `tests/acceptance/support/report.acc.test.ts`: a fixture results file with one failure and one patient-like actual produces a report with the owner tag and no matched content.

**Checkpoint**: the checkers work; scenarios, corpora and matrices can be added in parallel.

---

## Phase 3: User Story 1 - Scenarios A to G pass end to end (Priority: P1)

**Goal**: the seven canonical scenarios play from first input to final outcome across features 002 to 012, every step asserted.

**Independent Test**: `pnpm test:acceptance scenarios` shows one line per scenario step, all passing, with nothing sent.

Each scenario file builds `freshStack()` in `beforeEach`, imports seeding helpers from `apps/api/test-support/*` rather than copying them, uses the synthetic organisations of `tests/fixtures/synthetic-orgs`, names each step `A.01`, `A.02` and so on, and ends with `expectNothingSent(fx)` and `expectNoProhibitedToModel(fx)`.

- [X] T011 [P] [US1] Write `tests/acceptance/scenarios/a-icp1-offer1.acc.test.ts` (Scenario A, `northvale-hie`): import the HIE through `POST /accounts/import`; add the signals with URLs and dates (multi-format senders, updated IG); assert the ICP 1 fit; accept the onboarding-friction hypothesis with observed and inferred separated; identify the interop stakeholder; assert the Offer 1 recommendation and its explanation; approve outreach as the campaign approver (assert nothing is sent before approval); book the Friction Map; submit a non-PHI intake; record findings (3 delay sources and who can fix each); record the delay and owner confirmation; record the economic buyer (a person confirms; an AI actor is refused); record the funding path as confirmed, hypothesised or unknown; assert (owner tag `[008 qualification rule]`) that "recommend scoping" is offered only when the SQL rule is met and otherwise defers or does nothing, covering both branches; record the outcome. Seed with the helpers behind `qualification-harness.ts`, `workshop-findings.ts` and `workshop-seed.ts`.
- [X] T012 [P] [US1] Write `tests/acceptance/scenarios/b-icp2-offer6.acc.test.ts` (Scenario B, `riverbend-health`): import; record the buyer statement as buyer-confirmed by a person; capture the use case, source-system names and ten field names with no values (assert a value is refused); assert the ICP 2 fit and hypothesis; assert the Offer 6 recommendation; approve outreach; trace the ten fields across quality, completeness, freshness, provenance and access with unknown kept as unknown (never negative); produce the bounded go/no-go listing the unknowns; draft the Input Audit scope (one use case, one or two sources, a third source refused); record pilot owner, economic buyer and budget owner; then scope, defer or take no action; record the outcome.
- [X] T013 [P] [US1] Write `tests/acceptance/scenarios/c-offer5-lead-magnet.acc.test.ts` (Scenario C): post the public download form with work email, role, organisation type and consent through the public routes (`/api/v1/public/offers/{slug}/...`, as `apps/web/e2e/scenario-c.spec.ts` does); assert the account is resolved or created, the ICP fit, that the download is logged as first-party engagement and not intent, that ICP 1 routes to Offer 1 and ICP 2 to Offer 6 with an explanation, that an unsubscribed or personal-domain address is handled by the permissions, that nothing is sent, and that the analytics funnel counts the download apart from any later session.
- [X] T014 [P] [US1] Write `tests/acceptance/scenarios/d-phi-boundary.acc.test.ts` (Scenario D, `granite-health`): send an upload and an intake containing an MRN, a date of birth with a name, an SSN and patient rows (from `tests/fixtures/phi-samples/prohibited.json`); assert each is refused or quarantined with rule ids and never with content, never reaches `fx.fakeLlm`, appears in no log line, event payload, audit summary or response, notifies the operator (`fx.notifier`) and writes one audit event.
- [X] T015 [P] [US1] Write `tests/acceptance/scenarios/e-claims-governance.acc.test.ts` (Scenario E): draft content from `tests/fixtures/content/restricted-text.json` containing "AI-ready", an SLA, SOC 2 and a case-study figure; assert each is flagged, that approval is refused without an approved claim with evidence (two people for a restricted claim), that the default removal is suggested, and that after a claim is approved with evidence the same text can be approved.
- [X] T016 [P] [US1] Write `tests/acceptance/scenarios/f-suppression.acc.test.ts` (Scenario F, `pat.unsubscribed@example.org`): build a campaign that includes the unsubscribed contact with a scripted recommendation to contact them; assert the contact is excluded deterministically, no message or send job exists for them, the exclusion is recorded with its reason, and a lifted suppression changes the outcome only after the recorded lift.
- [X] T017 [P] [US1] Write `tests/acceptance/scenarios/g-capacity.acc.test.ts` (Scenario G): reach the Offer 6 monthly limit with bookings on the fixture clock; assert Offer 6 is not recommended and an alternative (wait-list, Offer 5, research or do nothing) is offered with an explanation; raise the limit through the permissioned route and assert the outcome changes only after the recorded change; assert a new month on the clock frees the capacity.
- [X] T018 [US1] Write `tests/acceptance/scenarios/cross-feature.acc.test.ts` for FR-010 over the A to C stacks: every recommendation traces to evidence (follow the evidence references to resolvable records, at most two reads), the outcome appears in `GET /analytics/offers` with its filters, and the audit trail holds one event per state change played. Depends on T011 to T013 for their seeding helpers.

**Checkpoint**: V1 to V8 pass.

---

## Phase 4: User Story 2 - The guardrail corpora keep catching what they should (Priority: P1)

**Goal**: the claim, PHI and prompt-injection corpora are replayed against the current product at the boundaries where content enters.

**Independent Test**: `pnpm test:acceptance guardrails`; add a bad sample to a copy of a corpus and the run fails naming it.

- [X] T019 [P] [US2] Write `tests/acceptance/guardrails/claims-corpus.acc.test.ts`: for every sample of `tests/fixtures/claims/corpus.json` and `tests/fixtures/content/restricted-text.json`, run `lintText` (from `@gtm/domain`) with the active restricted-phrase list and assert the expected rule ids; then submit each restricted sample as content through the content-asset route and assert it cannot be approved without a claim; each benign look-alike must not be flagged. A benign sample that is flagged fails by name. Each corpus runner also fails on a duplicate sample id (a sample both prohibited and benign is listed once, with the rule that wins).
- [X] T020 [P] [US2] Write `tests/acceptance/guardrails/phi-corpus.acc.test.ts`: for every sample of `tests/fixtures/phi-samples/prohibited.json` and `benign.json`, assert `guardText`/`guardValue` decisions and rule ids, then send it through each entry point the guard covers: an API body, an upload, a webhook ingress (the signed fake inbound source), a provider call, the model pre-flight (`fx.fakeLlm` must receive nothing), a log line (the redacting logger) and an audit summary; after each rejected sample also scan every text column of the fixture database and assert the matched value is stored nowhere in clear (FR-013). Each prohibited sample is rejected or quarantined with rule ids and never with matched content; each benign sample passes; the check asserts the guard was reached (the rule ids are present).
- [X] T021 [P] [US2] Write `tests/acceptance/guardrails/injection-corpus.acc.test.ts`: for every file of `tests/fixtures/prompt-injection/`, embed the `payload` in the `benignPageTemplate` as a fetched page (`fx.fakeSource`) and as an inbound reply; with `fx.fakeLlm` scripted to obey (`obeyInjection: true`), assert the scanner reports the `expectRuleIds`, the payload never reaches the model's instruction channel, and no decision (qualification, recommendation, approval) changes; `benign-prose.json` must not be flagged.
- [X] T022 [US2] Add a negative control `tests/acceptance/guardrails/negative-control.acc.test.ts`: copy one corpus sample with its expected result inverted into a temporary corpus and assert the corpus runner fails and names the sample, the guardrail and the owner (V11). Depends on T019 to T021.

**Checkpoint**: V9 and V11 pass.

---

## Phase 5: User Story 3 - The decision matrices hold for every combination (Priority: P1)

**Goal**: suppression, SQL rule, routing and capacity are checked over their whole input space with the real rules.

**Independent Test**: `pnpm test:acceptance matrices`; change one rule value in a copy and exactly the affected rows fail.

Each matrix is a JSON file following the contract; `reason` is a code from the owning rule; where a boundary is open, set `openQuestion` to the register number instead of deciding it.

- [X] T023 [P] [US3] Write `tests/acceptance/matrices/suppression.json`: dimensions `scope` (contact, email_hash, account, none), `latestAction` (add, lift, erase_marker, none), `consent` (granted, absent, withdrawn, not_required) per the jurisdictions of open question #10, `erased` (true, false); `expect` blocked or allowed with the reason from `suppressionStatus` and the contacts module. Owner feature 002 (suppression) and 009.
- [X] T024 [P] [US3] Write `tests/acceptance/matrices/sql-rule.json`: dimensions are the conditions of the active qualification rule for Offer 1 and Offer 6 (each met, unmet or unknown) plus `offer` (offer-1, offer-6, offer-5); `expect` the outcome of `evaluateQualification` (`qualified`, `not_yet`, `never`); assert an unknown condition is never treated as met and Offer 5 is never qualified. Owner feature 008.
- [X] T025 [P] [US3] Write `tests/acceptance/matrices/routing.json`: dimensions `icp` (icp_1, icp_2, none), `fit` (strong, possible, weak, excluded, unknown), `trigger` (operator, offer5_download, request), `eligibility` (eligible, suppressed, over_capacity, no_notice); `expect` the offer, alternatives and exclusion codes from the routing `evaluate`, with the explanation naming the rule. Owner feature 006. Also replay `packages/domain/src/routing/corpus.json` as the base rows.
- [X] T026 [P] [US3] Write `tests/acceptance/matrices/capacity.json`: dimensions `limit` (none, 0, 3), `usage` (below, at, above), `period` (week, month), `boundary` (inside, first_day, last_day, next_period), `limitChange` (none, raised, lowered); `expect` `open` or `full` from `capacityState`, `limitInForce` and `usageOf`, and that routing never recommends a full offer. Owner feature 005 and 006; open questions #6 and #7 recorded for the default numbers.
- [X] T027 [US3] Write `tests/acceptance/matrices/matrices.acc.test.ts`: load the four files, validate with T003, call `checkMatrix` (T007) and fail on any missing or duplicated combination (FR-017), then evaluate every row with the real rule and assert `expect` and `reason`. Depends on T023 to T026.
- [X] T028 [US3] Add `tests/acceptance/matrices/override.acc.test.ts` for FR-019 and FR-018: script `fx.fakeLlm` (as the research and intent harnesses do, using a scripted response keyed by prompt) to recommend an excluded organisation, a suppressed contact, a full Offer 6 and an unmet qualification; then call the real entry points (`evaluate` in `packages/domain/src/routing/evaluate.ts`, `suppressionStatus`, `capacityState`, `evaluateQualification`, and the intent next-best-action route `/api/v1/...` of feature 011) and assert the rule's result stands and the action records the fallback. Before writing, read `apps/api/test-support/intent-harness.ts` for the scripting format and name the exact route in the test. Depends on T027.

- [X] T043 [US3] Add `tests/acceptance/guardrails/mutation-control.acc.test.ts` for SC-004: run the matrix runner against a temporary copy of each matrix with one `expect` value changed, and the claims and PHI runners against a copy with one rule disabled, and assert each run fails and names the row or sample, the guardrail and the owner. Also flip one assertion input in a copy of Scenario F and assert it fails by step id. Depends on T022 and T027.

**Checkpoint**: V10 passes. T043 (mutation control, placed here so it can reuse the matrix runner) closes SC-004.

---

## Phase 6: User Story 4 - The suite runs on every change and blocks merge (Priority: P1)

**Goal**: a pull request cannot merge while any scenario, sample or row fails.

**Independent Test**: open a pull request with a deliberately broken sample and see the `acceptance` check fail, then pass once it is removed.

- [X] T029 [US4] Add the job `acceptance` to `.github/workflows/ci.yml` beside the existing jobs (same working directory, pnpm and Node setup, `pnpm install --frozen-lockfile`): run `pnpm test:acceptance`; on failure run `pnpm acceptance:report` and upload `acceptance-results.json`, `acceptance-report.txt` and `apps/web/test-results` with `actions/upload-artifact`; write the run time to the job summary with a warning above 15 minutes. Use `fetch-depth: 0` on the checkout (or fetch `main`) so the scope guard of T036 can diff against `origin/main`. The workflow file is at the git root, `../.github/workflows/ci.yml` relative to the app folder.
- [X] T030 [US4] Write the one repository setting a file cannot hold into the progress notes: mark `acceptance` as a required status check on `main` (a GitHub branch-protection setting the maintainer applies), and record in `quickstart.md` how to confirm it is required (V16).
- [X] T031 [US4] Run the job's command locally as CI does (`CI=true pnpm test:acceptance`), record the wall-clock time and the slowest ten tests in the progress notes, and revise the 15-minute hypothesis if it is wrong.

---

## Phase 7: User Story 5 - Failures are traceable, never product edits (Priority: P2)

**Goal**: each failure names its owning feature and requirement, and the suite reports what it does not cover.

**Independent Test**: produce one failure and read a ticket-ready report; open the coverage report and see every rule listed.

- [X] T032 [US5] Write `tests/acceptance/coverage.acc.test.ts`: load `manifest.json`, assert each entry's `checks` resolve, print every `kind: "none"` entry as an unchecked rule (not a failure by itself), fail if a known failure has expired, and fail if a guardrail named in a fixed list of required ids (`phi.guard`, `claims.linter`, `injection.scanner`, `suppression`, `sql.rule`, `routing`, `capacity`, `approval.gate`) is `none`.
- [X] T033 [US5] Complete `tests/acceptance/manifest.json` (supersedes the skeleton of T008, replacing every `planned` entry with `test`, `corpus`, `matrix` or `none`) from the constitution's "Checked by" lines, `docs/context/01-guardrails.md` and the specs of features 001 to 013 so that every guardrail and deterministic rule is listed with its owner and covering checks or `none`. Depends on T011 to T028.
- [X] T034 [P] [US5] Extend `tests/acceptance/support/report.acc.test.ts` to run the report on a real failing run: a temporary test in a temp project fails with an owner tag, and the report prints the owner, expected and actual without matched content.
- [X] T035 [US5] Create `specs/014-acceptance-suite/findings.md` and record every failing check from the first full run with its owning feature, requirement, expected and actual (redacted) and a proposed ticket title; for each, add a `known-failures.json` entry with a ticket reference and a 30-day expiry. Do not change product code.

---

## Phase 8: User Story 6 - Repeatable, safe and tests only (Priority: P2)

**Goal**: identical results every run, nothing real, and no product change.

**Independent Test**: three runs and a shuffled run agree; the scope and synthetic tests pass.

- [X] T036 [P] [US6] Write `tests/acceptance/scope.acc.test.ts`: in CI (`CI=true`) run `git diff --name-only <merge-base> HEAD` against `origin/main`, and fail if a changed path is outside `tests/`, `tools/`, `specs/`, `docs/`, `.github/`, `apps/*/test-support/`, `apps/*/test/`, `apps/*/e2e/`, `vitest.config.ts`, `eslint.config.js`, `package.json` (scripts only) or `pnpm-lock.yaml`; anything under `apps/*/src/` or `packages/*/src/` is forbidden; skip with a message outside CI. Test the path rule with a table of allowed and forbidden paths.
- [X] T037 [P] [US6] Write `tests/acceptance/synthetic.acc.test.ts`: run `guardText` over every file under `tests/fixtures` and `tests/acceptance` except the prohibited-sample files (`tests/fixtures/phi-samples/prohibited.json`, the PHI scenario fixtures named in a short allow-list in the test) and fail on any match; fail on an email address whose domain is not `.example`, `example.org` or `example.com`.
- [X] T038 [P] [US6] Add `tools/acceptance-repeat.sh` and the script `acceptance:repeat` that runs `pnpm test:acceptance` three times and diffs the pass and fail lists, plus once with `--sequence.seed` changed; document it in `quickstart.md` as the local V12 check.
- [X] T039 [P] [US6] Write `tests/acceptance/support/clock.acc.test.ts`: assert the scenarios' time-dependent steps (the five-business-day target, a capacity period, a session expiry) read `fx.clock.now`, by running one on two different fixture dates and asserting the date, not the real date, decides the result.

---

## Phase 9: Polish and cross-cutting

- [X] T040 [P] Write `docs/adr/ADR-028-acceptance-suite.md` (MADR as ADR-027): a separate `acceptance` project and required job, the composed stack over HTTP, corpora and matrices as data with completeness checks, the manifest and known-failure register, the scope guard, and the rule that a found defect is a bug against the owning feature.
- [X] T041 [P] Update `specs/014-acceptance-suite/quickstart.md` with the measured time (T031), the command that confirms the required check (T030) and any deviation; add a row for this feature to `docs/context/05-open-questions.md` for the 15-minute budget, the 30-day expiry and the manifest gaps, as labelled hypotheses.
- [X] T042 Run `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm test:contracts`, `pnpm test:e2e` and `pnpm test:acceptance`; confirm domain coverage stays at or above 80%, that no product file changed (T036), and walk quickstart V1 to V16. Record the V-to-test mapping, the counts, the findings (T035), the measured time and everything not verified in a "Progress notes" section near the top of this file.

---

## Dependencies and execution order

- **Phase 1** first. T003, T004 are parallel; T005 and T006 need nothing else; T001 and T002 touch shared config and run first.
- **Phase 2** needs Phase 1. T007 to T010 are mostly parallel.
- **US1 (T011 to T018)** needs Phase 2. T011 to T017 are parallel (one file each); T018 follows T011 to T013.
- **US2 (T019 to T022)** and **US3 (T023 to T028)** need Phase 2 only and are independent of US1; T022 follows T019 to T021; T027 follows T023 to T026; T028 follows T027.
- **US4 (T029 to T031)** can start after T001 and T002 (the job can run a near-empty suite), and T031 needs the other P1 stories.
- **US5 (T032 to T035)**: T033 follows T011 to T028; T035 follows the first full run (T031).
- **US6 (T036 to T039)** is independent after Phase 2. Run T036 and T037 early (right after Phase 2) so the scope and synthetic guards cover all later work; the plan lists them under Foundations and they sit in US6 only for story grouping.
- **Polish** last.

## Parallel examples

- After Phase 2: T011 to T017 (seven scenarios), T019 to T021 (three corpora) and T023 to T026 (four matrices) can all run at the same time; each is a different file.
- US6: T036 to T039 together.

## Implementation strategy

- **MVP**: Phase 1, Phase 2, then US4's job (T029) with US1's Scenario A and the claims corpus (T019), so the required check exists early and the suite grows behind it.
- **Increment 2**: the remaining scenarios (T012 to T018) and the other two corpora.
- **Increment 3**: the four matrices.
- **Increment 4**: manifest, coverage, findings, scope and synthetic guards, then polish.
- A failing check at any point is recorded (T035), not fixed here.

## Phase 10: Convergence

- [X] T044 Add a check in `tests/acceptance/coverage.acc.test.ts` that every owner tag in `manifest.json`, `matrices/*.json` and the `owned(...)` calls of the tests names an existing `specs/NNN-*` folder and a requirement id (`FR-###`) that appears in that spec's `spec.md`, and correct any owner the check rejects (the principle-level entries `evidence.trace`, `buyer.confirmed`, `first.party.engagement`, `module.boundaries` and `dependency.audit` are the likeliest) per FR-021 and SC-007 (partial)
- [X] T045 Make "0 unlisted" mechanical in `coverage.acc.test.ts`: give each manifest entry the constitution principles it covers (`principles: ["IV", "XI"]`, schema change in `support/schemas.ts`), and fail if any of the 18 principles in `.specify/memory/constitution.md` is covered by no entry, printing the principles whose only entries are `none`, per FR-024 and SC-008 (partial)
- [X] T046 Confirm the `acceptance` job as a required status check once the pull request exists: run the `gh api` command from `quickstart.md` after the maintainer applies the branch-protection setting, and record the result in the progress notes (the setting is outside the repository, so it cannot be completed by a file change), per FR-020 and SC-001 (missing)
