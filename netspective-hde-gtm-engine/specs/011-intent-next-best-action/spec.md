# Feature Specification: Intent Assessment and Next Best Action

**Feature Branch**: `011-intent-next-best-action`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Intent assessment and Next Best Action (read docs/context/00-source-prompt.md §§17, 23.6, 27.1 and Scenario G). User stories: 1. As a GTM operator, each account has an explainable IntentAssessment: ICP fit, problem category, external evidence strength, first-party engagement, buyer-confirmed pain, owner/champion/economic-buyer status, urgency, funding status, capability, offer fit, delivery capacity, supporting/contradictory evidence, buying stage, confidence band, rationale. Any numeric score is secondary and filter-only. 2. NextBestAction options: do nothing, research account, verify ICP, enrich stakeholder, request non-PHI artifact, invite to Offer 1, invite to Offer 6, offer Offer 5, schedule discovery/scoping call, request missing qualification info, prepare technical brief, prepare paid scope, alert service lead, suppress contact, disqualify/defer. Each has target, reason, evidence, urgency, confidence, owner, approval requirement, expiry/review date. 3. Deterministic pre-filter decides which actions are allowed (suppression, capacity, ICP exclusion, qualification state); the GTM Reasoning Agent only selects/explains among allowed actions. 4. Confidence band gates actions: low confidence permits only research/verify/do nothing. 5. NBAs expire and are re-evaluated on new events (event-driven + nightly job). 6. Operators accept, reject (with reason) or snooze NBAs; outcomes feed learning (012). Acceptance criteria: summitcare-health → research or do nothing; helixbio → do nothing/excluded; capacity-full Offer 6 never recommended; every NBA has evidence refs."

**Source note**: the business source sections named above (§§17, 23.6, 27.1) are not in the repository; this spec is built from the runbook entry for Feature 011, the guardrails, the glossary, the constitution, Scenario G and features 002 to 010. Every value not stated in those sources is a labelled hypothesis (open question #60).

## Clarifications

### Session 2026-12-04

- Q: Is a next best action proposed per account or per contact? → A: Per account: one current assessment and at most one open action per account; the action may target the account, a contact or a stakeholder role at it, and contact-level rules (suppression, permission) apply to the target.
- Q: What happens to an action a person already accepted when a later change makes it disallowed (for example the contact unsubscribes)? → A: The accepted action and its decision stay unchanged; it is marked "no longer allowed" with the rule, its owner is alerted, and the owning feature's own checks still refuse the step (nothing relies on the action to block it).
- Q: After a person rejects an action, may the same action be proposed again for that account? → A: Not until a relevant input for that account changes or 30 days pass (a hypothesis), whichever is first; the rejection reason is shown with any later proposal of the same action.
- Q: Do existing accounts get an assessment and an action when the feature goes live? → A: Yes: a one-off evaluation of every account (excluded ICP accounts included, which get "do nothing" or "disqualify or defer"), safe to run again.
- Q: How long are assessments, actions and decisions kept? → A: All versions are kept with no deletion (they hold identifiers, codes and short rationales, not personal text); feature 012 learns from the full history.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An explainable intent assessment for every account (Priority: P1)

A GTM operator opens an account and sees one current intent assessment that gathers, in plain words, everything the system knows about whether this organisation has a real, current reason to work with Netspective: its ICP fit, the problem category it may have, how strong the external evidence is, what first-party engagement there has been, whether the buyer has confirmed the pain, whether an owner, a champion and an economic buyer are known, urgency, funding status, which service capability and which offer fit, whether that offer has delivery capacity, the evidence for and against, the buying stage, a confidence band and a short rationale. Each item says where it came from (the record it was read from) and whether it is buyer-confirmed, observed, inferred or unknown. A number may be shown to sort or filter accounts, but it never decides anything.

**Why this priority**: every next best action rests on this picture; without it a recommendation cannot be explained or trusted (constitution I, II, XII).

**Independent Test**: For each synthetic account (`northvale-hie`, `riverbend-health`, `summitcare-health`, `helixbio`), produce an assessment and check each dimension against the records it was read from, with unknowns shown as unknown.

**Acceptance Scenarios**:

1. **Given** `northvale-hie` with a strong ICP 1 fit, a supported onboarding-friction hypothesis and approved signals, **When** its assessment is produced, **Then** every dimension is filled from the account's records with a reference to each, the economic buyer and funding path are "unknown" until confirmed in qualification, and the confidence band and buying stage are stated with a rationale.
2. **Given** `summitcare-health` with a possible ICP 2 fit and "no demonstrated data problem", **When** its assessment is produced, **Then** buyer-confirmed pain is "none", the problem category is "unknown" or "suspected" with no supporting evidence, and the confidence band is low.
3. **Given** `helixbio` with an excluded ICP fit, **When** its assessment is produced, **Then** the ICP fit is "excluded" with the matched exclusion, and the buying stage is "not a target".
4. **Given** a first-party download only, **When** the assessment is produced, **Then** the download appears as first-party engagement, never as buyer-confirmed pain or buying intent.
5. **Given** an AI agent repeating a guess that a person is the economic buyer, **When** the assessment is produced, **Then** the economic buyer status stays as recorded in qualification (never upgraded by repetition or by a job title).

---

### User Story 2 - A next best action chosen only from the allowed actions (Priority: P1)

For each account, the system proposes one next best action, with the alternatives it considered, from a fixed list: do nothing, research account, verify ICP, enrich stakeholder, request a non-PHI artifact, invite to Offer 1, invite to Offer 6, offer Offer 5, schedule a discovery or scoping call, request missing qualification information, prepare a technical brief, prepare a paid scope, alert the service lead, suppress a contact, and disqualify or defer. Fixed rules first decide which actions are allowed (suppression, capacity, ICP exclusion, qualification state, confidence band); the reasoning assistant only chooses among the allowed actions and explains the choice. Each action carries its target (account, contact or stakeholder), reason, evidence references, urgency, confidence band, suggested owner, whether a person must approve it, and an expiry or review date.

**Why this priority**: this is the feature's purpose and carries every acceptance criterion: excluded accounts are not pursued, full offers are not recommended, weak evidence leads only to research, and every action is evidenced.

**Independent Test**: Run the action selection for each synthetic account and for Scenario G (Offer 6 full); check the allowed set, the chosen action, the alternatives and the evidence references.

**Acceptance Scenarios**:

1. **Given** `summitcare-health`, **When** a next best action is produced, **Then** it is "research account" or "do nothing", with the reason "no demonstrated data problem" and its evidence references.
2. **Given** `helixbio`, **When** a next best action is produced, **Then** it is "do nothing" or "disqualify or defer" with the ICP exclusion as the reason, and no offer, call or outreach is allowed.
3. **Given** Offer 6 has reached its capacity for the period (Scenario G), **When** any ICP 2 account is assessed, **Then** "invite to Offer 6" is never proposed, the record shows it was removed by the capacity rule, and an alternative (wait-list, Offer 5, research or do nothing) is proposed with an explanation.
4. **Given** a suppressed or unsubscribed contact, **When** actions are produced, **Then** no action that contacts that person is allowed, whatever the assistant says.
5. **Given** the assistant proposes an action outside the allowed set, **When** its output is checked, **Then** it is rejected, the rejection is recorded, and the fixed fallback choice is used.
6. **Given** any next best action, **When** it is stored, **Then** it has at least one evidence reference; an action without one is refused.
7. **Given** the assistant is switched off or unavailable, **When** an action is produced, **Then** a fixed, rule-based choice among the allowed actions is made with a template explanation, and it is marked as not assisted.

---

### User Story 3 - Low confidence permits only research, verification or doing nothing (Priority: P1)

When the assessment's confidence band is low, the only allowed actions are research account, verify ICP, enrich stakeholder and do nothing; outreach, offers, calls, briefs, paid scopes and service lead alerts are not allowed until confidence rises. Medium confidence allows the outreach and offer actions that the other rules permit; scoping and paid-scope actions also need the qualification state that supports them.

**Why this priority**: the constitution makes "do nothing" a first-class outcome and forbids acting on weak evidence; this gate is how that is enforced.

**Independent Test**: For each confidence band, compute the allowed actions over a table of account states and check the gate.

**Acceptance Scenarios**:

1. **Given** a low confidence band and an otherwise eligible ICP 1 account, **When** allowed actions are computed, **Then** only research account, verify ICP, enrich stakeholder and do nothing are allowed, and each removed action lists "low confidence" as the reason.
2. **Given** "prepare paid scope", **When** the account's qualification has not met its SQL rule, **Then** the action is not allowed, whatever the confidence band.
3. **Given** a confidence band that rises after a buyer confirms the pain, **When** the action is re-evaluated, **Then** the newly allowed actions may be proposed and the change is recorded.

---

### User Story 4 - Act on a next best action: accept, reject with a reason, or snooze (Priority: P2)

An operator works through a queue of next best actions (and the panel on each account), and for each one accepts it, rejects it with a reason, or snoozes it until a date. Accepting never sends, books or commits anything by itself: it records that a person will take the step, with its owner and due date; actions that need approval need a person who holds the approval right. Every decision is kept with who, when and why, so that feature 012 can learn from outcomes.

**Why this priority**: people, not the system, take the actions; the decisions are what later learning measures.

**Independent Test**: Accept, reject and snooze actions of each kind as each role; check permissions, the recorded decision, and that nothing is sent.

**Acceptance Scenarios**:

1. **Given** a proposed "invite to Offer 1", **When** an operator accepts it, **Then** the decision is recorded with the owner and due date, the action is marked accepted, nothing is sent, and the acceptance is published for later learning.
2. **Given** a proposed action, **When** an operator rejects it, **Then** a reason is required (from a fixed list, with optional notes), and the rejection is recorded and published.
3. **Given** an operator snoozes an action until a date, **When** that date passes, **Then** the action returns to the queue, re-evaluated against the current state.
4. **Given** an action that needs approval (for example "prepare paid scope"), **When** a person without the approval right accepts it, **Then** it is refused and the refusal is audited.
5. **Given** an AI or system actor, **When** it tries to accept, reject or snooze, **Then** it is refused.

---

### User Story 5 - Actions expire and are re-evaluated when things change (Priority: P2)

Every proposed action has an expiry or review date. When something relevant happens (a new or reviewed signal, a hypothesis change, a qualification change, a reply, a workshop held, a capacity change, a suppression, a change of ICP fit), the affected account is re-evaluated; a nightly run re-evaluates every account whose action has expired or whose snooze has ended. A re-evaluation never changes a past action: it supersedes it with a new one and keeps the history.

**Why this priority**: an action that was right last month may be wrong today (capacity filled, a contact unsubscribed); stale actions must not linger.

**Independent Test**: Change each kind of input and run the nightly re-evaluation; check that open actions are superseded or expired as expected and that decided actions are not changed.

**Acceptance Scenarios**:

1. **Given** an open "invite to Offer 6" and Offer 6 then becomes full, **When** the capacity change is processed, **Then** the action is superseded by one from the new allowed set with the reason "capacity".
2. **Given** a contact unsubscribes, **When** the change is processed, **Then** any open action that would contact them is superseded at once.
3. **Given** an action past its expiry, **When** the nightly run happens, **Then** it is marked expired and a new action is produced from the current state.
4. **Given** an action that an operator already accepted, **When** inputs change, **Then** the accepted action and its decision are kept unchanged, and the owner is shown that the situation has changed; if the change makes the action disallowed (for example the contact unsubscribes), it is marked "no longer allowed" with the rule and the owner is alerted.
5. **Given** many events for one account within a short time, **When** they are processed, **Then** the account is re-evaluated once for the batch, not once per event.

---

### Edge Cases

- An account with no records beyond its name: the assessment is mostly "unknown", the confidence band low, and the action "research account" or "do nothing".
- Contradictory evidence (a signal and a buyer statement disagree): both appear in the assessment; contradiction lowers confidence; the buyer-confirmed statement is not overridden by an observed signal.
- An account that fits both ICPs: the assessment shows both fits; offer actions follow feature 006's routing precedence.
- An offer with no capacity limit set: it is treated as not confirmed to have room (as in feature 006), and the limitation is stated.
- An ICP fit recorded as "unknown": only research account, verify ICP, enrich stakeholder and do nothing are allowed.
- A workshop the buyer missed (a no-show): there is no event for it, so the nightly run re-evaluates accounts with a no-show since its last run.
- A medtech account (ICP on hold): treated like an excluded ICP for outreach and offers, with "on hold" as the reason.
- A contact who is suppressed while the account is not: account-level actions remain possible; actions targeting that contact are removed.
- The assistant's explanation contains a claim (an SLA, "AI-ready", a price): the explanation is refused and the fixed template is used; claims rules apply to explanations as to content.
- The same account is evaluated at the same moment by an event and by the nightly run: only one new action results.
- An operator rejects every action for an account: the account shows "no open action" until the next relevant change or the review date; a rejected action is not proposed again for 30 days unless a relevant input changes.
- Go-live: every existing account is evaluated once; running the evaluation again creates no duplicate open actions.
- Patient-like text reaching the assessment or rationale: it is refused by the PHI boundary check; nothing reaches the assistant.

## Requirements *(mandatory)*

### Functional Requirements

#### Intent assessment

- **FR-001**: The system MUST maintain one current intent assessment per account, with these dimensions: ICP fit, problem category, external evidence strength, first-party engagement, buyer-confirmed pain, owner status, champion status, economic buyer status, urgency, funding status, service capability, offer fit, delivery capacity, supporting evidence, contradictory evidence, buying stage, confidence band and rationale.
- **FR-002**: Every dimension MUST be read from the records that own it (ICP fit from feature 002, signals from 003, hypotheses from 004, capabilities, offers and capacity from 005, routing from 006, workshops from 007, qualification facts from 008, engagement from 010), MUST cite the records it was read from, and MUST carry an evidence status (buyer-confirmed, observed, derived interpretation, AI hypothesis, unverified assumption, contradictory or unknown).
- **FR-003**: The assessment MUST NOT upgrade a status beyond the owning record: economic buyer, funding path and decision authority come only from confirmed qualification facts and are never inferred from a title, seniority, engagement or an assistant's statement; first-party engagement (downloads, opens, clicks) MUST NOT count as buyer-confirmed pain or buying intent.
- **FR-004**: The confidence band (low, medium, high) MUST be computed by fixed, versioned, tested rules from the assessment's evidence (its strength, freshness, buyer confirmation and contradictions), not by a language model. The rules are labelled hypotheses.
- **FR-005**: The buying stage MUST be one of a fixed, versioned list (not a target, no signal, problem suspected, problem confirmed, engaged, qualifying, scoping, deferred), derived by fixed rules; the list and rules are labelled hypotheses.
- **FR-006**: Any numeric priority score MUST be secondary: it MAY be used to sort and filter accounts and actions, and MUST NOT be used to decide which actions are allowed or chosen. It MUST be labelled as a hypothesis with its version.
- **FR-007**: Each assessment MUST be kept as a version with the time, the inputs' references and the rule versions used; a new assessment never changes an earlier one.
- **FR-008**: The rationale MUST be short, written from the assessment's dimensions and evidence, and MUST NOT contain a restricted claim, a price, patient-like data or hidden reasoning.

#### Allowed actions

- **FR-009**: The action list MUST be exactly: do nothing, research account, verify ICP, enrich stakeholder, request a non-PHI artifact, invite to Offer 1, invite to Offer 6, offer Offer 5, schedule a discovery or scoping call, request missing qualification information, prepare a technical brief, prepare a paid scope, alert the service lead, suppress a contact, and disqualify or defer.
- **FR-010**: Before any language model is used, a fixed, versioned, tested function MUST decide, for an account (and for each contact where an action targets one), which actions are allowed, and for each removed action the rule that removed it. Given the same state and rule version, the result MUST be identical on every run.
- **FR-011**: The allowed-actions rules MUST at least: remove every action that contacts a suppressed, unsubscribed, opted-out or non-permitted contact or account (features 002, 006, 009, 010); remove every offer action whose offer is full, not in force or without a confirmed capacity limit (Scenario G, feature 005); remove every outreach, offer, call, brief and scope action for an excluded or on-hold ICP fit; permit only research, verify ICP, enrich stakeholder and do nothing when the ICP fit is unknown or the confidence band is low; permit "prepare paid scope" only when the account's qualification meets its SQL rule (feature 008); permit "invite to Offer 1" only for an ICP 1 fit and "invite to Offer 6" only for an ICP 2 fit, following feature 006's routing; and always permit "do nothing".
- **FR-012**: "Suppress contact" and "disqualify or defer" MUST be proposals only: carrying them out uses the existing suppression and qualification paths, by a person.

#### Choosing and explaining the action

- **FR-013**: The reasoning assistant MAY only choose one action from the allowed set (and rank up to two alternatives from it) and explain the choice. Its output MUST be validated against a fixed schema; an action outside the allowed set, a missing evidence reference, an evidence reference that is not one of the supplied records, a restricted claim, patient-like text or an invalid shape MUST be rejected and recorded, and the fixed fallback choice used.
- **FR-014**: When the assistant is switched off, over its cost cap or unavailable, the system MUST choose by a fixed, versioned order of preference among the allowed actions and explain the choice from a template; the action MUST be marked as not assisted. The assistant is off unless configured.
- **FR-015**: The assistant MUST be given only the assessment's dimensions, the allowed actions and the evidence records as data, with no contact email address, no free text from forms or replies beyond what earlier features already allow, and nothing patient-like; untrusted text MUST be treated as data, never as instructions.
- **FR-016**: Every next best action MUST carry: the action, its target (account, contact or stakeholder), the reason, at least one evidence reference, urgency (low, normal, high), confidence band, suggested owner (by role), whether a person must approve it, the expiry or review date, the alternatives considered, the actions removed with their rules, the rule versions used, and whether it was assisted (with the model and prompt version) or not.
- **FR-017**: Every action MUST answer "why this, why now, why this person, what would change it" (constitution XII) in its explanation.
- **FR-018**: The approval requirement MUST be fixed per action (a labelled hypothesis): outreach and offer actions follow feature 009's approval rules; "prepare paid scope" needs the service lead; "suppress contact" and "disqualify or defer" need a person with the matching right; research, verification and do nothing need no approval.
- **FR-019**: Urgency and the default expiry or review date MUST be set by fixed rules (labelled hypotheses; for example high urgency reviewed within 3 days, normal within 14, low within 30).

#### Decisions

- **FR-020**: An operator MUST be able to accept, reject or snooze each open action. Rejecting MUST require a reason from a fixed list (for example wrong timing, wrong person, evidence wrong, already in hand, not a fit, other) with optional notes; snoozing MUST require a date no more than 30 days ahead (a hypothesis).
- **FR-021**: Accepting an action MUST NOT send a message, book a session, create a campaign, change a qualification or suppress anyone by itself; it records the owner and due date so a person takes the step through the feature that owns it.
- **FR-022**: Accepting an action that needs approval MUST require a person holding the matching right; AI and system actors MUST NOT accept, reject or snooze any action.
- **FR-023**: Every decision MUST be kept, unchanged, with who, when, the action version it applied to and the reason, and MUST be published (identifiers and codes only) for outcome learning in feature 012.

#### Expiry and re-evaluation

- **FR-024**: An account MUST be re-evaluated when a relevant change happens: a signal recorded or reviewed, a hypothesis changed, an ICP fit changed, a qualification fact or outcome changed, a reply received or classified, an engagement event recorded, a workshop held or missed, an offer's capacity or status changed, a suppression or opt-out recorded, or a buyer statement confirmed. Changes for one account close together MUST lead to one re-evaluation.
- **FR-025**: A nightly run MUST mark expired actions as expired, return snoozed actions whose date has passed, and re-evaluate those accounts.
- **FR-026**: A re-evaluation MUST supersede an open action with a new one (keeping the earlier one and the reason it was superseded) and MUST NOT change an accepted, rejected or expired action; an accepted action whose inputs have changed MUST be flagged to its owner, and one that the current rules no longer allow MUST be marked "no longer allowed" with the rule and its owner alerted. The owning feature's own checks (suppression, capacity, eligibility, SQL rules) still refuse the step; nothing relies on the action to block it.
- **FR-026a**: After a person rejects an action, the same action MUST NOT be proposed again for that account until a relevant input for the account changes or 30 days pass (a hypothesis), whichever is first; a later proposal of it MUST show the earlier rejection and its reason.
- **FR-027**: A change that removes an open action from the allowed set (a contact suppressed, an offer full, an ICP excluded) MUST supersede it without waiting for the nightly run.
- **FR-027a**: When the feature goes live, every account MUST be evaluated once (excluded ICP accounts included), and the evaluation MUST be safe to run again without duplicating open actions.

#### Screens, permissions and records

- **FR-028**: Operators MUST have a queue of open actions across accounts (filterable by action, urgency, owner, confidence band, offer and due date, sortable by the secondary score) and a panel on the account workspace showing the assessment, the current action with its alternatives and removed actions, and the history of actions and decisions.
- **FR-029**: Access MUST be permission-controlled: viewing assessments and actions, deciding actions, and approving actions that need approval MUST each map to rights held by roles; refusals MUST be audited. The role mapping is a hypothesis recorded for confirmation.
- **FR-030**: Every assessment, action, supersession, expiry and decision MUST be audited, and MUST publish a change notice carrying identifiers and codes only (assessment updated, action proposed, action decided, action expired).
- **FR-031**: No assessment, action or decision MUST store credentials, patient-level data, prices, budgets or the text of a restricted claim.
- **FR-032**: Every version of an assessment, action, allowed-action result and decision MUST be kept with no deletion (they hold identifiers, codes and short rationales only), so that outcome learning can use the full history.

### Key Entities *(include if feature involves data)*

- **Intent assessment**: one version per evaluation of an account: each dimension with its value, evidence status and references; confidence band; buying stage; rationale; secondary score; rule versions; time.
- **Allowed-action result**: for an evaluation, each action allowed or removed, and for each removed action the rule and the facts behind it.
- **Next best action**: the proposed action with its target, reason, evidence references, urgency, confidence band, suggested owner, approval requirement, expiry or review date, alternatives, assisted or not, and its state (open, snoozed, accepted, rejected, superseded, expired).
- **Action decision**: an accept, reject or snooze by a person, with the reason, the owner and due date (accept) or the snooze date, and the time. An accepted action may later be marked "no longer allowed" with the rule.
- **Action rule set**: the versioned rules for allowed actions, the confidence band, the buying stage, urgency and expiry, and the fallback order (labelled hypotheses).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For the five synthetic accounts, 100% of next best actions match the acceptance criteria: `summitcare-health` research or do nothing; `helixbio` do nothing or disqualify/defer; no offer or outreach action for an excluded ICP.
- **SC-002**: With an offer full for the period, 0 actions inviting to that offer are proposed across all accounts, and every affected account shows an alternative with an explanation.
- **SC-003**: 100% of next best actions carry at least one evidence reference that resolves to a stored record, and 100% state the rule that removed each disallowed action.
- **SC-004**: 0 actions outside the allowed set are ever stored, including when the assistant proposes one (each such proposal is rejected and recorded).
- **SC-005**: With low confidence, 0 actions other than research account, verify ICP, enrich stakeholder or do nothing are proposed.
- **SC-006**: A change that removes an open action from the allowed set (a suppression, an offer becoming full) supersedes it within one minute; the nightly run leaves 0 open actions past their expiry.
- **SC-007**: With the assistant switched off, every account still receives a next best action with an explanation.
- **SC-008**: 0 messages, bookings, campaigns, qualification changes or suppressions happen as a result of accepting an action without a further step by a person in the owning feature.
- **SC-009**: An operator can read an account's assessment and decide its action in under two minutes on the account panel.
- **SC-010**: 100% of decisions are recorded with who, when and why, and published for outcome learning.

## Assumptions

- The intent assessment is derived by fixed rules from records other features own; the reasoning assistant explains and chooses among allowed actions but does not set any dimension of the assessment. (The runbook names an "IntentAssessment" AI contract; here it validates the assistant's explanation of the assessment, not its facts.)
- One current assessment and at most one open next best action per account; an action may target the account, a contact or a stakeholder role at that account, and contact-level rules apply to the target (clarified 2026-12-04). Alternatives are listed with the action, not as separate open actions.
- The assistant (the GTM Reasoning Agent) is off by default, has its own cost cap, and is used through the existing AI gateway with schema validation and the PHI check, as in features 004 to 010.
- Feature 006's offer recommendation stays the source of offer routing; the "invite to Offer 1 / Offer 6" and "offer Offer 5" actions use its outcome and its capacity and eligibility rules rather than repeating them.
- Feature 012 (learning) reads the published decisions; this feature only records and publishes them.
- The confidence-band rules, buying-stage list, urgency and expiry defaults, the fallback order, the reject reasons, the snooze limit, the secondary score and the role mapping are hypotheses recorded in open question #60.
- Synthetic data only: the five synthetic accounts and Scenario G are the acceptance fixtures.
