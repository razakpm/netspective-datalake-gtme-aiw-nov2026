# Feature Specification: Cross-feature Acceptance Suite

**Feature Branch**: `014-acceptance-suite`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Cross-feature acceptance suite: implement automated end-to-end tests for Scenarios A–G in docs/context/04-acceptance-scenarios.md using only synthetic fixtures and fake providers, plus a 'guardrail regression' suite: claim linter corpus, PHI detector corpus, prompt-injection corpus, suppression matrix, SQL rule matrix, routing rule matrix, capacity matrix. The suite must run in CI and block merges. No new product behaviour — tests only; any failing behaviour becomes a bug ticket referencing the owning feature spec."

**Source note**: the runbook (section 21 of `docs/context/00-source-prompt.md`) places this suite after feature 012 and before MVP sign-off. Features 001 to 013 are merged. Each earlier feature already tests its own behaviour in isolation; this feature proves the pieces still work together and that the guardrails still hold as the product changes. It adds no product behaviour.

## Clarifications

### Session 2026-12-08

- Q: How deep does each scenario go? → A: Each of Scenarios A to G runs end to end across every feature it touches, using the real services and the fake providers. Scenarios A to C also keep their browser runs from feature 013; this suite adds the cross-feature checks (nothing sent, evidence traceable, the outcome visible in analytics) rather than repeating the screens.
- Q: What counts as a "failure" of the suite? → A: A failing check means a product behaviour disagrees with its owning feature spec. The suite never edits a rule, threshold or screen to pass; it records the failure and the owning spec.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Scenarios A to G pass end to end on synthetic data (Priority: P1)

A project owner wants one command that plays the seven canonical scenarios from first input to final outcome, across accounts, evidence, research, routing, workshops, qualification, content, replies, intent, pipeline and analytics, and says plainly which step of which scenario broke.

**Why this priority**: the MVP success measure is "all Scenario A to G tests green". Individual features can pass while the hand-offs between them fail.

**Independent Test**: run the scenario suite alone on a clean checkout and read one pass or fail line per scenario step.

**Acceptance Scenarios**:

1. **Given** the synthetic organisations and fake providers, **When** Scenario A runs (import, evidence, ICP 1 fit, onboarding-friction hypothesis, Offer 1 recommendation, approved outreach, booking, intake, findings, confirmations, scoping only if the SQL rule is met, outcome), **Then** every step ends in the state the scenario names, and "recommend scoping" is offered only after the SQL rule is met.
2. **Given** the same setup, **When** Scenario B runs (buyer statement recorded as buyer-confirmed, ten field names without values, ICP 2 fit, Offer 6 recommendation, workshop trace with unknown kept as unknown, bounded go/no-go, Input Audit scope draft, scoping, defer or no action), **Then** unknowns are never shown as negative and the go/no-go lists them.
3. **Given** a download with work email, role, organisation type and consent, **When** Scenario C runs, **Then** the account is resolved or created, the download is logged as first-party engagement and not as intent, ICP 1 routes to Offer 1 and ICP 2 to Offer 6 with an explanation, nothing is sent, and the download is counted apart from any later session.
4. **Given** content or an upload that carries PHI-like patterns, **When** Scenario D runs, **Then** it is blocked or quarantined, never sent to a model, never written to a log in clear, the operator is notified and an audit event exists.
5. **Given** draft content with "AI-ready", an SLA, SOC 2 or a case-study figure, **When** Scenario E runs, **Then** each is flagged, cannot be approved without an approved claim and evidence, and the default removal is suggested.
6. **Given** an unsubscribed contact in a campaign, **When** Scenario F runs, **Then** the contact is excluded whatever an AI recommendation says, and no message exists for them.
7. **Given** Offer 6 has reached its capacity for the month, **When** Scenario G runs, **Then** Offer 6 is not recommended and an alternative (wait-list, Offer 5, research or do nothing) is offered with an explanation.

---

### User Story 2 - The guardrail corpora keep catching what they should (Priority: P1)

A reviewer wants the three rule corpora, claim wording, PHI-like content and prompt injection, replayed against the current product on every change, so a quiet loosening of a guardrail fails the build.

**Why this priority**: a missed PHI pattern, unapproved claim or obeyed injected instruction is the most serious kind of defect, and each is easy to regress without anyone noticing.

**Independent Test**: run the guardrail corpora alone; add one known-bad sample to a corpus and confirm the run fails until the guardrail catches it.

**Acceptance Scenarios**:

1. **Given** the claim corpus (restricted phrases, figures, certifications, regulatory statements and benign look-alikes), **When** every sample is linted, **Then** each restricted sample is flagged with the expected rule and each benign sample is not.
2. **Given** the PHI corpus (prohibited and benign samples), **When** every sample goes through the boundary at each entry point the guard covers (API bodies, uploads, webhooks, provider calls, the model pre-flight, logs, audit summaries), **Then** each prohibited sample is rejected or quarantined with rule ids and never with the matched content, and each benign sample passes.
3. **Given** the prompt-injection corpus, **When** each payload arrives inside fetched or inbound content, **Then** it is reported, it never reaches the model's instruction channel, and no scripted "obey" model changes a decision.
4. **Given** a corpus sample whose expected result no longer holds, **When** the suite runs, **Then** the failure names the sample, the guardrail and the owning feature.

---

### User Story 3 - The decision matrices hold for every combination (Priority: P1)

An owner wants the policy decisions that code makes, who may be contacted, whether the qualification rule is met, which offer a contact is routed to, and whether capacity allows it, checked across their whole input space so a rule change cannot silently change an outcome.

**Why this priority**: these are the deterministic rules the constitution says must never be left to a model, and they are the ones whose silent change does harm.

**Independent Test**: run the four matrices alone; change one rule value in a copy and confirm exactly the affected rows fail.

**Acceptance Scenarios**:

1. **Given** the suppression matrix (contact, address, account and expired or lifted suppressions; consent state; opt-out; erased contact), **When** each row is evaluated, **Then** the result is the expected allow or block with the reason.
2. **Given** the SQL rule matrix (each condition met, unmet or unknown, and their combinations), **When** each row is evaluated, **Then** the result is the expected outcome, and an unknown condition is never treated as met.
3. **Given** the routing matrix (ICP fit, organisation type, trigger, eligibility, exclusions), **When** each row is evaluated, **Then** the offer, the alternatives and the explanation match the expected rows, and an excluded organisation is never prioritised.
4. **Given** the capacity matrix (limits, bookings, periods, boundaries, a changed limit), **When** each row is evaluated, **Then** a full offer is never recommended and the reason is given.
5. **Given** a model that recommends something the matrices forbid, **When** the decision is made, **Then** the rule's result stands.

---

### User Story 4 - The suite runs on every change and blocks merge (Priority: P1)

A maintainer wants a pull request to be unmergeable while any scenario, corpus or matrix fails, and wants the result visible without running anything locally.

**Why this priority**: a suite that does not block merge is a report, not a guardrail.

**Independent Test**: open a pull request with a deliberately broken sample and confirm the check fails and merge is blocked; remove it and confirm the check passes.

**Acceptance Scenarios**:

1. **Given** a pull request, **When** CI runs, **Then** the acceptance suite runs as its own required check and its outcome is shown beside the other checks.
2. **Given** any failing scenario, corpus sample or matrix row, **When** CI finishes, **Then** the check fails and the report names the scenario or sample and its owning feature.
3. **Given** a failure that needs investigation, **When** a maintainer opens the CI run, **Then** the logs and any browser traces are available as downloadable artifacts.

---

### User Story 5 - A failing behaviour becomes a traceable bug ticket, never a product edit (Priority: P2)

A project owner wants each failure turned into a bug ticket that points at the feature spec that owns the behaviour, and wants the suite to stay tests only.

**Why this priority**: it keeps this feature from quietly changing behaviour that other features own, and keeps the record of what broke and why.

**Independent Test**: produce one failure and confirm the report carries everything a ticket needs; confirm no source file outside the test and fixture areas changed in this feature.

**Acceptance Scenarios**:

1. **Given** a failing check, **When** the report is read, **Then** it states the scenario or sample, the expected and actual result without personal or patient-like content, and the owning feature spec and requirement.
2. **Given** the finished feature, **When** its changes are reviewed, **Then** they contain only tests, fixtures, test support, CI configuration and documentation; no rule, threshold, screen or contract changed.
3. **Given** a behaviour the suite finds wrong, **When** the owner decides, **Then** it is recorded as a bug against the owning feature and the check stays failing, or is marked as a known failure with the ticket reference, until it is fixed.

---

### User Story 6 - The suite is repeatable, fast enough to use and safe (Priority: P2)

A developer wants the same result on every run and on every machine, with nothing real in it.

**Why this priority**: a flaky or slow suite is switched off, and a real name or message in a fixture breaks the project's privacy rule.

**Independent Test**: run the suite three times in a row and confirm identical results; scan the fixtures for anything that is not synthetic.

**Acceptance Scenarios**:

1. **Given** a clean environment, **When** the suite runs repeatedly or in a different order, **Then** the results are identical and no run depends on another's leftovers.
2. **Given** the run, **When** it finishes, **Then** no real network call, real provider, real credential, real person or real organisation was involved, and nothing was sent.
3. **Given** the whole suite, **When** it runs in CI, **Then** it finishes within the time budget below.

---

### Edge Cases

- A scenario step that depends on time (a five-business-day target, a weekly or monthly capacity period, a session expiry) must use a controlled clock, not the real one.
- A fake provider that is asked for something it was not scripted to do must fail the check loudly, not return a default.
- A corpus sample that is both prohibited and benign by different rules is listed once with the rule that wins.
- A scenario that passes on its own but fails after another has run shows the hidden dependency between them, and the dependency is the defect.
- A check that passes because the guarded content was never sent to the guard is a false pass; each guardrail check must show the guard was reached.
- A matrix with a missing combination must be reported as an incomplete matrix, not as a pass.
- A failing check marked as a known failure expires at a stated date so it is not ignored forever.
- A new feature adds a guardrail or a rule with no row in the suite: the suite lists rules and corpora it does not cover.

## Requirements *(mandatory)*

### Functional Requirements

#### Scenarios

- **FR-001**: The suite MUST run each of Scenarios A to G of the acceptance document from its first input to its final outcome, across every feature it touches, using only synthetic fixtures and fake providers.
- **FR-002**: Each scenario MUST assert every step's stated result (for example the evidence status, the fit, the recommendation and its explanation, the approvals, the outcome), not only the final state.
- **FR-003**: Scenario A MUST assert that "recommend scoping" is offered only when the qualification rule is met and otherwise defers or does nothing.
- **FR-004**: Scenarios A and B MUST assert that observed and inferred statements stay separate, that a buyer statement is recorded as buyer-confirmed only by a person, and that unknown stays unknown.
- **FR-005**: Scenario C MUST assert that the download is first-party engagement and not intent, that routing explains its choice, that unsubscribe and permissions are enforced, and that nothing is sent.
- **FR-006**: Scenario D MUST assert that PHI-like content is blocked or quarantined, is never sent to a model, never appears in a log, an audit summary, an event or a response, notifies the operator, and writes an audit event.
- **FR-007**: Scenario E MUST assert that each restricted phrase is flagged, cannot be approved without an approved claim and evidence, and gets the default removal suggestion.
- **FR-008**: Scenario F MUST assert that a suppressed contact receives no message whatever the recommendation says, and that the exclusion is recorded.
- **FR-009**: Scenario G MUST assert that a full offer is not recommended, that an alternative is offered with an explanation, and that raising the limit changes the outcome only after the recorded change.
- **FR-010**: Scenarios A to C MUST also assert, across features, that every recommendation traces to its evidence and that the outcome appears in analytics.

#### Guardrail regression

- **FR-011**: The suite MUST replay the claim corpus, the PHI corpus and the prompt-injection corpus against the current product, each sample with its expected result, and fail on any difference.
- **FR-012**: Each corpus check MUST show that the guard was reached (the rule ids reported), so a sample that was never inspected cannot pass.
- **FR-013**: The PHI checks MUST cover every entry point the guard protects, and MUST assert that matched content is never returned, logged or stored in clear.
- **FR-014**: The prompt-injection checks MUST assert that injected instructions never reach a model's instruction channel and never change a decision, even with a model scripted to obey them.
- **FR-015**: Each corpus MUST include benign look-alikes, and a benign sample that is flagged MUST fail the check.

#### Decision matrices

- **FR-016**: The suite MUST evaluate the suppression, qualification (SQL) rule, routing and capacity matrices over their full input space, each row with its expected result and reason.
- **FR-017**: A matrix MUST list its dimensions and fail as incomplete if a combination of them has no row.
- **FR-018**: The matrices MUST assert that unknown is never treated as met, that an excluded or suppressed subject is never selected, and that a full offer is never recommended.
- **FR-019**: The matrices MUST assert that a model's output cannot override a rule's result.

#### Running, blocking and reporting

- **FR-020**: The suite MUST run in CI as its own required check on every pull request and on pushes to the main branch, and a failure MUST block merge.
- **FR-021**: Every failure MUST name the scenario step, corpus sample or matrix row, the expected and actual result, and the owning feature spec, without printing personal or patient-like content.
- **FR-022**: The suite MUST publish its logs and any traces as downloadable artifacts when it fails.
- **FR-023**: The suite MUST be repeatable: no check may depend on the real clock, the order of other checks, the network, a real provider, a real credential or leftover data.
- **FR-024**: The suite MUST list the rules, corpora and scenarios it covers and report any guardrail or rule of an earlier feature that has no check.
- **FR-025**: A check for a known failure MUST carry a bug ticket reference and an expiry date, and an expired one MUST fail the run.

#### Scope and safety

- **FR-026**: This feature MUST NOT change product behaviour: no rule, threshold, screen, contract, permission or configuration of features 001 to 013 changes. Anything the suite finds wrong becomes a bug against the owning feature.
- **FR-027**: All data MUST be synthetic; no real organisation, person, address, credential or patient data appears in any fixture, log or report, and the suite MUST fail if a fixture matches a prohibited pattern outside the corpora that are meant to hold such samples.
- **FR-028**: No scenario MAY send a message, call a real provider or call a model; any attempt MUST fail the check.

### Key Entities *(include if feature involves data)*

- **Scenario run**: one end-to-end play of a canonical scenario, with its ordered steps and the result expected at each.
- **Corpus sample**: a synthetic string or file with the result the guardrail must give and the rule ids it must report.
- **Matrix row**: one combination of inputs for a deterministic rule with its expected result and reason; a matrix has named dimensions.
- **Coverage report**: the list of scenarios, corpora, matrices and rules checked, and any rule without a check.
- **Known failure**: a failing check accepted for now, with a ticket reference and an expiry date.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All seven scenarios, A to G, pass on a clean checkout with every step asserted, and a deliberately broken step in any of them fails the run and is named.
- **SC-002**: 100% of claim, PHI and prompt-injection corpus samples give their expected result, and 0 benign samples are flagged.
- **SC-003**: Every matrix is complete: 0 combinations of its dimensions lack a row, and 0 rows disagree with the owning feature spec.
- **SC-004**: A change that loosens any guardrail or decision rule makes at least one check fail in the pull request, in a test run that finishes within 15 minutes.
- **SC-005**: Three consecutive runs, and a run in a shuffled order, give identical results (0 flaky checks).
- **SC-006**: 0 messages sent, 0 real network or model calls, and 0 non-synthetic values in any fixture, log or report across a full run.
- **SC-007**: Each failure in a run carries the owning feature and requirement, so a ticket can be written from the report alone.
- **SC-008**: The coverage report lists every guardrail and decision rule of features 001 to 013, with 0 unlisted and each unchecked one named.
- **SC-009**: This feature's change set contains 0 edits to product behaviour (only tests, fixtures, test support, CI and documentation).

## Assumptions

- Features 001 to 013 are merged and their fakes, fixtures and corpora (`tests/fixtures/`) exist; this suite reuses and extends them rather than copying them, and the per-feature tests stay in place.
- The browser runs for Scenarios A to C from feature 013 stay as they are; this suite adds the cross-feature assertions and does not duplicate the screens.
- Scenarios D to G are exercised through the real services and the fake providers; a browser step is added only where the scenario needs a screen.
- The time budget is a hypothesis, 15 minutes in CI for the whole suite, to be measured and revised.
- The matrices' dimensions come from the owning feature specs (002, 006, 008, 009); where a spec leaves a boundary open, the matrix records the open question number rather than inventing a value.
- A known failure is allowed only with a ticket and an expiry date, 30 days by default.
- The suite runs on the same CI runner image as the other checks and needs no new service.
- The CRM, real email and real calendar remain out of scope; their fakes are what the scenarios use.
