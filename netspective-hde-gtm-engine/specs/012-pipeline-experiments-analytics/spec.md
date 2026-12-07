# Feature Specification: Pipeline, Experiments and Analytics

**Feature Branch**: `012-pipeline-experiments-analytics`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Lightweight pipeline, validation experiments, outcomes and GTM analytics (read docs/context/00-source-prompt.md §§19, 20, 21). User stories: 1. Opportunity stages: target identified, researched, ICP matched, hypothesis formed, engaged, offer requested, session booked, session held, problem validated, qualified, scoping, proposal, won, lost, deferred, disqualified — with stage history, actor, timestamp, reason. No invented deal value or close probability; commercial values only when buyer-confirmed. 2. Optional CRMProvider sync (integration-first): if a CRM exists, the engine pushes stage changes and pulls nothing it doesn't need. 3. Experiments: record design, target cohort, contact attempts, sessions, observations, pass bar and decision. Seed the "Offer 1 two-week validation" (Days 1–3 prep; Days 3–10 contact 15–20 warm HIE/program-operator contacts targeting 5–6 sessions; Days 10–14 evaluate) with pass bar: ≥5 held, ≥3 name a specific delay and owner, ≥2 agree to scoping, ≥1 plausible funding path. Decision cannot be "pass" automatically on incomplete data; human records decision and rationale, including the documented fallbacks (weaker ICP1 → prioritise Offer 6/ICP2; pain without funding → consider benchmark/program-linked scoping). 4. Outcome, Feedback and QualificationEvent records capture why things won/lost/deferred and which hypotheses were validated/rejected. 5. Analytics (all KPIs from source §20.1): ICP/acquisition, Offer 1 funnel, Offer 6 funnel, Offer 5 funnel, pipeline, operational (engineer hours per workshop, sessions/month, response time, research/LLM cost, capacity utilisation). Source targets shown as hypotheses beside actuals. 6. Learning questions from source §20 answerable via saved reports. Acceptance criteria: funnel numbers reconcile with underlying events in tests; experiment decision requires human; KPIs filterable by period, ICP, offer."

**Source note**: the business source sections named above (§§19, 20, 20.1, 21) are not in the repository. This spec is built from:

- the runbook entry for Feature 012;
- the guardrails, the glossary and the constitution;
- acceptance Scenarios A, B and C;
- open questions #3 and #15;
- features 002 to 011.

The KPI list, the source targets beyond those in the guardrails, and the learning questions are reconstructed from those sources. Every value not stated there is a labelled hypothesis (open question #61).

## Clarifications

### Session 2026-12-04

- Q: Does an account have one open opportunity, or one per offer it is pursuing? → A: One open opportunity per account; the offer in play is the latest requested, and each offer's funnel is counted from its own records.
- Q: May a person record "pass" when a pass-bar criterion is not met or its data is incomplete? → A: No. "Pass" is refused with no override; the person records "inconclusive" or "extend" (or completes the missing records) instead.
- Q: Who may record an experiment decision? → A: The Sales and service lead and the Administrator (a restricted right); GTM operators build the cohort and record attempts and observations; the read-only executive views only.
- Q: How is response time measured? → A: Elapsed calendar hours from an inbound reply or offer request to the first human response (a sent reply, a booking or a recorded call), reported as the median per period.
- Q: What does a buyer-confirmed commercial value hold, and who sees it? → A: One current amount with its currency and an evidence reference per opportunity; each change is a new version; it is visible only to roles with the commercial-value right (Sales and service lead, Administrator, read-only executive) and is left out of exports for everyone else.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A lightweight pipeline with stage history (Priority: P1)

A GTM operator sees every pursued account as an opportunity moving through fixed stages:

- target identified
- researched
- ICP matched
- hypothesis formed
- engaged
- offer requested
- session booked
- session held
- problem validated
- qualified
- scoping
- proposal

It ends in one of four closing stages: won, lost, deferred or disqualified.

Early stages advance on their own when the owning feature records the matching fact. For example, "session held" follows when a workshop is marked held, and "qualified" follows when the SQL rule is met and the outcome is "qualified". A person moves an opportunity to proposal or to a closing stage, always with a reason.

Every move is kept in the stage history with who moved it, when, from which stage, to which stage, and why. The system never invents a deal value or a close probability. A commercial value appears only when a person records one that the buyer confirmed, with evidence.

**Why this priority**: The pipeline is the spine that outcomes, funnels and learning are measured against. Every other story reads from it.

**Independent Test**: Run the synthetic Scenario A and B accounts through their events. Check each opportunity's stages, the history entries and their actors, and that no value or probability exists unless a confirmed one was recorded.

**Acceptance Scenarios**:

1. **Given** `northvale-hie` imported, researched, matched to ICP 1 and with a hypothesis, **When** those facts are recorded by their features, **Then** its opportunity reaches "hypothesis formed". There is one history entry per stage, each with the system as actor and the triggering record as the reason.
2. **Given** an Offer 1 workshop for `northvale-hie` marked held, **When** the change is processed, **Then** the opportunity moves to "session held" (passing "session booked" if it was not yet recorded), and each step is in the history.
3. **Given** an opportunity at "session held", **When** an operator tries to move it to "qualified" while the qualification does not meet its SQL rule, **Then** the move is refused with the unmet conditions.
4. **Given** an opportunity, **When** a person moves it to "lost", "deferred" or "disqualified", **Then** a reason from a fixed list is required, and the move is recorded with who and when.
5. **Given** any opportunity, **When** it is viewed or exported, **Then** it shows no deal value, forecast amount or close probability unless a person recorded a buyer-confirmed value with an evidence reference. A value entered without evidence is refused.
6. **Given** an AI or system actor, **When** it tries to move an opportunity to proposal or to a closing stage, or to record a commercial value, **Then** it is refused.
7. **Given** a stage reached automatically, **When** the triggering record is later corrected (for example a workshop marked held by mistake is changed to a no-show), **Then** the opportunity is not moved back by itself. Its owner is shown the conflict and may move it back with a reason.

---

### User Story 2 - Run the Offer 1 two-week validation experiment (Priority: P1)

The GTM lead (acting with the Sales and service lead role) runs the seeded "Offer 1 two-week validation" experiment. The design is already recorded:

| Days | Phase | Plan |
|---|---|---|
| 1–3 | Preparation | — |
| 3–10 | Contact | Reach 15 to 20 warm HIE or program-operator contacts, aiming for 5 to 6 sessions |
| 10–14 | Evaluation | — |

The pass bar has four criteria:

- at least 5 sessions held;
- at least 3 participants name a specific delay and its owner;
- at least 2 agree to scoping;
- at least 1 plausible funding path.

The lead chooses the target cohort (accounts and contacts). The system then counts the following from the records other features own:

- contact attempts
- sessions booked and held
- delays named with an owner
- scoping agreements
- funding paths

The lead can add observations. At the end, the system shows each criterion as met, not met, or incomplete, with the records behind each count. A person then records the decision and the rationale.

The system never records "pass" by itself. "Pass" is refused while any criterion is unmet or its data is incomplete.

The decision may name one of the documented fallbacks:

- a weaker ICP 1 than expected → prioritise Offer 6 and ICP 2;
- pain without funding → consider benchmark or program-linked scoping.

**Why this priority**: The runbook says Offer 1 is validated manually first, and this experiment is the earliest thing that creates business value. A wrong "pass" would commit the team to the wrong ICP.

**Independent Test**: Seed the experiment. Run a synthetic cohort with 4 held sessions, then with 5. Check the counts, the criterion states, the refusal of "pass" at 4, and that only a person can record a decision.

**Acceptance Scenarios**:

1. **Given** a fresh installation, **When** experiments are listed, **Then** "Offer 1 two-week validation" exists with its phases, cohort target (15 to 20 contacts), session target (5 to 6) and four pass-bar criteria. The criteria and targets are labelled as hypotheses.
2. **Given** a cohort of synthetic HIE contacts with 4 held Offer 1 workshops, **When** the evaluation is shown, **Then** "at least 5 held" is not met (4 of 5), each count links to its records, and recording "pass" is refused.
3. **Given** 5 held workshops but 2 with no recorded findings, **When** the evaluation is shown, **Then** the delay-and-owner criterion is "incomplete" (not "not met"), and "pass" is refused until the findings are recorded or the lead records a different decision.
4. **Given** all criteria met, **When** the lead records "pass" with a rationale, **Then** the decision is kept with who, when, the criterion counts at that moment, and the rationale. The system did not record it on its own.
5. **Given** the ICP 1 evidence is weaker than expected, **When** the lead records "fail", **Then** they may choose the fallback "prioritise Offer 6 / ICP 2", which is recorded with the decision and changes nothing else by itself.
6. **Given** a contact in the cohort who is suppressed or unsubscribed, **When** the cohort is built, **Then** the contact is shown as not contactable and does not count towards the contact target.
7. **Given** an AI or system actor, **When** it tries to record an experiment decision, **Then** it is refused.

---

### User Story 3 - Record why things were won, lost or deferred (Priority: P1)

When an opportunity closes, a person records an outcome:

- won, lost, deferred or disqualified;
- a reason from a fixed list, with optional notes;
- the hypotheses the engagement validated or rejected;
- the offer and paid engagement type involved.

People also record feedback: what a buyer or a delivery engineer said about an offer, a session or a proposal, with its source and evidence status.

Each change to an opportunity's qualification is also kept as a qualification event. These come from feature 008's facts, rule results and outcomes, so the pipeline shows qualification progress alongside the stages.

Outcomes never change the hypothesis records themselves. They point to hypotheses, and any status change still happens through feature 004's review.

**Why this priority**: "Why we lost" and "which hypotheses held up" are the learning the whole engine exists to produce.

**Independent Test**: Close synthetic opportunities as won, lost and deferred with reasons and hypothesis links. Check the stored outcome, the qualification events, and that hypothesis statuses are untouched.

**Acceptance Scenarios**:

1. **Given** an opportunity at "proposal", **When** a person records "won" with the hypotheses the engagement validated, **Then** the outcome is kept with who, when, the reason, the offer, the paid engagement type and the hypothesis references, and the opportunity moves to "won".
2. **Given** an outcome naming a hypothesis as rejected, **When** it is saved, **Then** the hypothesis's own status is unchanged. The outcome is listed on the hypothesis as evidence a reviewer may use.
3. **Given** `metro-health-partners` (confirmed problem, no economic buyer), **When** its opportunity is deferred, **Then** the reason "no economic buyer" (or similar from the fixed list) is required and kept, with a revisit date if given; no message is sent on that date.
4. **Given** a qualification fact confirmed or a rule result changed in feature 008, **When** the change is processed, **Then** a qualification event is added to the opportunity's history with the fact, the old and new status, and the record it came from.
5. **Given** feedback from a workshop participant, **When** it is recorded, **Then** it carries its source (buyer statement, internal observation), its evidence status and a short summary, and holds no patient-like data, price or restricted claim.

---

### User Story 4 - GTM analytics with source targets beside actuals (Priority: P2)

The GTM lead and executives open analytics. Each KPI has an actual value, the records behind it, and the source target beside it labelled "hypothesis" (or "measured" or "replaced" once reviewed). KPIs can be filtered by period, ICP and offer. The KPIs cover:

- **ICP and acquisition:** accounts by ICP fit, accounts researched, hypotheses formed and validated, contacts reached, and reply rate.
- **Offer 1 funnel:** invited → requested → booked → held → delay and owner named → economic buyer identified → funding path confirmed → scoping → proposal → won.
- **Offer 6 funnel:** invited → requested → booked → held → go/no-go given → owner, economic buyer and budget owner confirmed → scoping within five business days → Input Audit proposal → won.
- **Offer 5 funnel:** downloads → ICP-matched downloads → routed to Offer 1 or Offer 6 → session requested → held. Measured separately; a download is never counted as qualified.
- **Pipeline:** opportunities by stage, time in stage, stage conversion, win, loss and defer reasons, and a buyer-confirmed value only where one exists.
- **Operations:**
  - engineer hours per workshop (preparation and session);
  - sessions held per month;
  - response time to replies and requests;
  - research and AI cost (in total, per account researched and per held session);
  - capacity used against each offer's limit;
  - next-best-action acceptance rate.

Every funnel number must reconcile exactly with the underlying records.

**Why this priority**: The team needs these numbers to know whether the hypotheses hold. They depend on the pipeline and outcome records, so they come after them.

**Independent Test**: Load a fixed synthetic event set. Check every funnel step's count against a direct count of the underlying records, and check the filters and target labels.

**Acceptance Scenarios**:

1. **Given** a fixed set of synthetic events, **When** the Offer 1 funnel is shown for a period, **Then** each step's count equals the number of distinct accounts with the matching underlying records in that period. The test recomputes each count from the records and finds no difference.
2. **Given** the source target "70% booked → held", **When** the Offer 1 booked-to-held conversion is shown, **Then** the target appears beside the actual, labelled "hypothesis", with when it was last reviewed.
3. **Given** a filter for ICP 2 and Offer 6 over one month, **When** the KPIs are shown, **Then** only accounts with an ICP 2 fit and Offer 6 records in that month are counted, and the filters are shown with the figures.
4. **Given** Offer 5 downloads that later led to an Offer 1 session, **When** the Offer 5 funnel is shown, **Then** download → session is counted, the download is never counted as a qualified lead, and it is not counted twice in the Offer 1 funnel's "requested" step.
5. **Given** a KPI with no data in the period, **When** it is shown, **Then** it reads "no data" rather than zero or a guess, and a conversion with a zero denominator is shown as "not applicable".
6. **Given** a person who holds the right to manage targets, **When** they update a source target with a measured value and a note, **Then** the earlier value is kept, the status becomes "measured" or "replaced", and the change is audited.

---

### User Story 5 - Saved reports that answer the learning questions (Priority: P2)

The GTM lead opens a set of saved reports, each answering one learning question:

- Which ICP turns sessions into scoping best?
- Which hypotheses are validated most often, and which are rejected?
- Which signals came before a held session?
- Why are opportunities lost or deferred?
- How long does each stage take?
- What does a held session cost in engineer hours and AI cost?
- Are the source targets holding?
- Do accepted next best actions lead to sessions?

Each report runs with the same period, ICP and offer filters as the KPIs, shows the records it counted, and can be exported. People can save their own filtered copies of a report.

**Why this priority**: The runbook's learning questions are what the GTM lead reviews each cycle. The reports reuse the analytics, so they come last.

**Independent Test**: Run each saved report over the fixed synthetic event set and check its answer against a direct count.

**Acceptance Scenarios**:

1. **Given** the fixed synthetic event set, **When** "Why are opportunities lost or deferred?" is run, **Then** it lists each reason with its count, and the counts sum to the number of lost and deferred opportunities in the period.
2. **Given** a saved report, **When** a person saves a copy with their own filters, **Then** the copy is kept under their name and the original is unchanged.
3. **Given** a report, **When** it is exported, **Then** the export holds the same figures and filters as the screen, with no contact email addresses, patient-like data or restricted claim text.

---

### User Story 6 - Optional CRM sync of stage changes (Priority: P3)

If the organisation uses a CRM, an administrator switches on the CRM connection. From then on the engine pushes each opportunity's stage changes, closing outcome and buyer-confirmed value (if one exists) to the CRM. It pulls nothing except the CRM's own reference for the record, which it needs to update the same record next time.

With no CRM, nothing is sent, and the pipeline and outcomes can be exported as a file instead (open question #15). The engine stays the place where evidence and stages live; it is not a CRM.

**Why this priority**: The runbook marks this as optional and integration-first, and no CRM is confirmed (open question #15).

**Independent Test**: With a fake CRM switched on, move opportunities through stages. Check exactly what was sent, that it was sent once per change, and that a CRM failure never blocks a stage change.

**Acceptance Scenarios**:

1. **Given** no CRM switched on, **When** an opportunity changes stage, **Then** nothing is sent anywhere, and the pipeline export lists the change.
2. **Given** a fake CRM switched on, **When** an opportunity moves to "session held", **Then** one update is sent with the account name, the opportunity's reference, stage, time and reason code, and the CRM's reference is stored. No contact details, notes, evidence text or AI output are sent.
3. **Given** the CRM is unavailable, **When** a stage change happens, **Then** the stage change succeeds, the push is retried later, and a lasting failure is shown to administrators.
4. **Given** a change in the CRM, **When** the engine next syncs, **Then** it does not pull or apply it. The engine's stage stays the source of truth.

---

### Edge Cases

- **An account with two offers in play** (Offer 5 download and Offer 1 workshop): it has one open opportunity, and its offer is the latest one requested. Each offer's funnel counts the account separately at its own steps.
- **A closed opportunity re-engaged later:** a lost, deferred or disqualified opportunity stays closed. A new one is opened, linked to the earlier one, and the history of both is kept.
- **An excluded ICP account** (`helixbio`): no opportunity is opened by the system; a person may open one only by recording "disqualified" with the exclusion as the reason.
- **Unsubscribed contact:** `pat.unsubscribed@example.org` is never counted as a contact attempt, even if an operator tried to add them to an experiment cohort.
- **Events out of order** (a workshop marked held before the booking is recorded): the opportunity takes the furthest stage reached and fills the skipped stages in the history, marked "inferred from later stage".
- **Experiment window:** an experiment past its end date with no decision is shown as "awaiting decision". Nothing is decided by itself.
- **Sessions outside the window:** sessions held after the experiment window are shown but not counted, unless the lead extends the window with a reason.
- **One account, two sessions naming delays:** the delay-and-owner criterion counts held Offer 1 sessions whose findings name at least one confirmed delay with its owner. Each session has one buyer contact, so two sessions with the same account count twice (a hypothesis; the workshop records hold findings per session, not per participant; plan research R-07).
- **Funding path "hypothesised":** counts as "plausible" for the experiment's funding criterion, while it never counts towards qualification (feature 008).
- **Zero denominators:** a conversion with a zero denominator shows "not applicable", never 0% or 100%.
- **Targets with no source value** (marked "to be provided"): shown without a target, never with an invented one.
- **Restricted text:** a buyer-confirmed value entered as free text with a price-like phrase in notes is refused; values are entered only in the value field with its evidence reference.
- **AI cost spanning periods** (an invocation near a period boundary): counted in the period of its time.
- **Buyer Review question set:** the five questions are not in the source (open question #3). The experiment's interview script shows "Buyer Review question set — input required" and never invents questions.

## Requirements *(mandatory)*

### Functional Requirements

#### Pipeline

- **FR-001**: The system MUST keep opportunities with exactly these stages, in this order:
  - target identified
  - researched
  - ICP matched
  - hypothesis formed
  - engaged
  - offer requested
  - session booked
  - session held
  - problem validated
  - qualified
  - scoping
  - proposal

  It MUST also have the closing stages won, lost, deferred and disqualified.
- **FR-002**: An account MUST have at most one open opportunity at a time. A closed opportunity MUST stay closed. Re-engaging opens a new opportunity linked to the earlier one.
- **FR-003**: Stages up to and including "scoping" MUST advance automatically, forward only, when the owning feature records the matching fact. The mapping is versioned and a labelled hypothesis:

  | Stage | Fact that triggers it | Feature |
  |---|---|---|
  | target identified | account created or imported | 002 |
  | researched | research run completed | 004 |
  | ICP matched | ICP fit strong or possible | 002 |
  | hypothesis formed | a hypothesis recorded | 004 |
  | engaged | a reply or a first-party engagement | 010 |
  | offer requested | an offer request or download | 006 |
  | session booked | a workshop booked | 007 |
  | session held | a workshop held | 007 |
  | problem validated | a problem confirmed by the buyer | 008 |
  | qualified | SQL rule met and outcome "qualified" | 008 |
  | scoping | a scope request created or a scoping call held | 008 |

  The system MUST NOT open an opportunity for an excluded or on-hold ICP account by itself.
- **FR-004**: A person MUST be able to move an opportunity forward to "proposal", to a closing stage, or back to an earlier stage, always with a reason. Moves to "lost", "deferred" and "disqualified" MUST use a reason from a fixed list (a labelled hypothesis) with optional notes. A deferral MAY carry a revisit date, which MUST NOT trigger any message.
- **FR-005**: "Qualified" MUST be refused unless feature 008's SQL rule is met for that account's offer and its latest outcome is "qualified". "Won" MUST be refused unless the opportunity has reached "proposal".
- **FR-006**: Every stage change MUST be kept in the stage history, never changed or deleted. Each entry records:
  - who made it (a person, or the system with the triggering record);
  - when;
  - from which stage and to which stage;
  - the reason.

  Skipped stages filled automatically MUST be marked "inferred from later stage".
- **FR-007**: When a record that triggered an automatic stage is later corrected, the opportunity MUST NOT move back by itself. Its owner MUST be shown the conflict.
- **FR-008**: The system MUST NOT compute, store or display a deal value, forecast, weighted pipeline or close probability. A commercial value MAY be recorded only by a person, only as buyer-confirmed, and only with an evidence reference to a buyer statement. It is classified as confidential commercial data and never set by an AI or system actor. It is one current amount with its currency per opportunity; each change is kept as a new version. It is visible only to roles holding the commercial-value right (the Sales and service lead, the Administrator and the read-only executive, a hypothesis) and is left out of screens and exports for everyone else.
- **FR-009**: AI and system actors MUST NOT move an opportunity to "proposal" or a closing stage, move it backwards, or record a commercial value.

#### Experiments

- **FR-010**: The system MUST keep experiments, each with:
  - a design (hypothesis tested, phases with day ranges, start and end dates);
  - a target cohort of accounts and contacts;
  - targets for contacts and sessions;
  - a pass bar of criteria, each with a threshold and the records it counts;
  - observations;
  - a decision with its rationale.
- **FR-011**: The system MUST seed "Offer 1 two-week validation", with its targets and pass bar labelled as hypotheses:
  - Phases: preparation on days 1–3, contact on days 3–10, evaluation on days 10–14.
  - Contact target: 15–20 warm HIE or program-operator contacts.
  - Session target: 5–6.
  - Pass bar:

    | Criterion | Threshold |
    |---|---|
    | Offer 1 sessions held | at least 5 |
    | Participants who name a specific delay and its owner | at least 3 |
    | Accounts that agree to scoping | at least 2 |
    | Plausible funding path (confirmed or hypothesised) | at least 1 |

- **FR-012**: Cohort members MUST be checked against suppression and contact permission (features 002, 009, 010). A suppressed, unsubscribed or non-permitted contact MUST be shown as not contactable and MUST NOT count towards the contact target. Building a cohort MUST NOT send anything.
- **FR-013**: Contact attempts, sessions booked and held, delays named with an owner, scoping agreements and funding paths MUST be counted by fixed, tested rules from the records the owning features hold (features 007 to 010). Each count MUST link to the records behind it, counted only within the experiment window unless a person extends the window with a reason. People MAY add manual contact attempts and observations, labelled as manual.
- **FR-014**: Each criterion MUST be shown as met, not met or incomplete. It is incomplete when the records needed to count it are missing, for example a held session with no recorded findings.
- **FR-015**: Only a person holding the experiment-decision right MUST be able to record a decision, with a rationale:
  - The decision is one of pass, fail, inconclusive or extend.
  - "Pass" MUST be refused while any criterion is not met or incomplete, with no override; the person records "inconclusive" or "extend", or completes the missing records first.
  - The right is restricted and held by the Sales and service lead and the Administrator (a hypothesis). GTM operators build the cohort and record attempts and observations.
  - The system MUST NOT record any decision by itself.
  - The decision MUST keep the criterion counts at the moment it was made.
- **FR-016**: A decision MAY name one of the documented fallbacks: "prioritise Offer 6 / ICP 2" when ICP 1 is weaker than expected, or "consider benchmark or program-linked scoping" when there is pain without funding. Naming a fallback MUST record it only. It changes no rule, ICP, routing or offer by itself.
- **FR-017**: People with the right MUST be able to create further experiments with the same structure. Changing an experiment's pass bar after its contact phase has started MUST require a reason and keep the earlier version.

#### Outcomes, feedback and qualification events

- **FR-018**: Closing an opportunity MUST record an outcome: won, lost, deferred or disqualified, with a reason from a fixed list, optional notes, the offer and paid engagement type involved, and references to the hypotheses validated or rejected. Outcomes are never changed; a correction is a new outcome with a reason.
- **FR-019**: An outcome's hypothesis references MUST NOT change any hypothesis status. They MUST be visible on the hypothesis as material for feature 004's review.
- **FR-020**: People MUST be able to record feedback on an offer, a session, a proposal or an outcome. Each item has its source (buyer statement or internal observation), an evidence status, a short summary and evidence references.
- **FR-021**: Every change to the qualification behind an opportunity MUST be added to its history as a qualification event, with the item, the old and new status, and the source record. The changes are a fact confirmed or revised, a rule result changed, or an outcome recorded in feature 008.
- **FR-022**: Outcomes, feedback, qualification events and stage histories MUST NOT hold:
  - patient-like data or credentials;
  - a price or budget figure (the buyer-confirmed value field of FR-008 excepted);
  - restricted claim text.

  Text fields MUST pass the existing PHI boundary check and the restricted-phrase check.

#### Analytics

- **FR-023**: The system MUST provide KPIs in six groups. The exact list and definitions are versioned and labelled as hypotheses (open question #61); each KPI MUST state its definition.
  - ICP and acquisition
  - Offer 1 funnel
  - Offer 6 funnel
  - Offer 5 funnel
  - pipeline
  - operations
- **FR-024**: Every funnel step and KPI MUST be computed from the underlying records by fixed, tested rules, never by a language model. Each figure MUST be traceable to the records it counted.
- **FR-025**: Funnels MUST count distinct accounts per step within the period, by the time of the step's record. Offer 5 MUST be measured separately: a download MUST NOT count as qualified, and MUST NOT be counted twice in another offer's funnel.
- **FR-026**: Every KPI and report MUST be filterable by period, ICP (1, 2, or all) and offer, and MUST show the filters applied.
- **FR-027**: Source targets MUST be shown beside actuals. Each carries its value, its status (hypothesis, measured or replaced), its source, and when it was last reviewed. The seeded targets are the conversion figures in the guardrails, for example:
  - 70% booked → held;
  - 30% held → scoping;
  - 60% request → held.

  Targets the repository does not state MUST be shown as "to be provided", never invented. Updating a target MUST keep the earlier value and be audited.
- **FR-028**: A figure with no data MUST show "no data", and a conversion with a zero denominator MUST show "not applicable".
- **FR-029**: Operational KPIs MUST use the records other features keep:
  - engineer preparation and session hours (feature 007);
  - sessions held (feature 007);
  - response time: elapsed calendar hours from an inbound reply or offer request to the first human response (a sent reply, a booking or a recorded call), reported as the median per period (features 006, 007, 008, 010);
  - research and AI cost (research runs and AI gateway records, feature 004 onwards);
  - capacity used against each offer's limit (feature 005);
  - next-best-action decisions (feature 011).
- **FR-030**: Analytics figures MUST be refreshed at least hourly and on request. Each figure MUST show the time it was computed.

#### Saved reports

- **FR-031**: The system MUST provide one saved report per learning question, at least:
  - ICP to scoping conversion;
  - hypotheses validated and rejected;
  - signals before a held session;
  - loss and deferral reasons;
  - time in stage;
  - cost per held session;
  - targets against actuals;
  - next-best-action acceptance against sessions.

  The list is a labelled hypothesis (open question #61).
- **FR-032**: People MUST be able to save copies of a report with their own filters. A saved copy MUST NOT change the original.
- **FR-033**: Reports, KPIs, the pipeline and outcomes MUST be exportable as a file with the same figures and filters as the screen. An export MUST contain no contact email address, patient-like data or restricted claim text.

#### CRM sync

- **FR-034**: A CRM connection MUST be optional and off by default. With it off, nothing MUST be sent to any CRM.
- **FR-035**: With the connection on, the system MUST push each opportunity's creation, stage changes, closing outcome and buyer-confirmed value (if any).
  - The push carries only the account name, the opportunity reference, the stage, the time, the reason code and the value.
  - It never carries contact details, notes, evidence text, feedback or AI output.
  - Each change MUST be pushed once, even if retried.
- **FR-036**: The system MUST NOT pull data from the CRM, except the CRM's own reference for each pushed record. Changes made in the CRM MUST NOT change the engine's records.
- **FR-037**: A CRM failure MUST NOT block or undo a stage change. Pushes MUST be retried, and a lasting failure MUST be shown to administrators and audited.

#### Permissions, events and records

- **FR-038**: Access MUST be controlled by rights held by roles, and refusals MUST be audited. The role mapping is a hypothesis.
  - Viewing the pipeline.
  - Moving stages and recording outcomes and feedback.
  - Recording commercial values, and viewing them.
  - Managing experiments.
  - Deciding experiments.
  - Viewing analytics.
  - Managing targets.
  - Managing the CRM connection.

  A read-only executive MUST be able to view the pipeline, experiments and analytics without changing anything.
- **FR-039**: The system MUST publish change notices carrying identifiers and codes only:
  - opportunity created;
  - opportunity stage changed;
  - outcome recorded;
  - proposal sent (the move to "proposal");
  - experiment decided.

  Every stage change, outcome, feedback item, experiment decision, target update and CRM push MUST be audited.
- **FR-040**: Opportunities, stage histories, outcomes, feedback, qualification events, experiments, observations and decisions MUST be kept with no deletion.
- **FR-041**: When the feature goes live, an opportunity MUST be opened for every existing non-excluded account. Its stage MUST be set from the account's existing records, with the history filled and marked "backfilled". The backfill MUST be safe to run again.

### Key Entities *(include if feature involves data)*

- **Opportunity**: one pursuit of an account. It holds:
  - the current stage, the offer in play and the paid engagement type if known;
  - the owner;
  - an optional buyer-confirmed commercial value (amount, currency and evidence; each change a new version);
  - its state (open or closed);
  - a link to any earlier opportunity for the same account.
- **Stage history entry**: one move. It records the from and to stages, the actor (person or system with the triggering record), the time, and the reason. It is marked inferred or backfilled where that applies.
- **Outcome**: the closing result. It records won, lost, deferred or disqualified; the reason and notes; the offer and paid engagement type; the hypotheses validated or rejected; a revisit date for a deferral; who and when.
- **Feedback**: a statement about an offer, session, proposal or outcome, with its source, evidence status, summary and evidence references.
- **Qualification event**: one change to the qualification behind an opportunity, with the item, the old and new status, and the source record.
- **Experiment**: a validation experiment. It holds the design, phases and window; the cohort; the contact and session targets; the pass-bar criteria (each with a threshold, the counting rule and the hypothesis label); and its state.
- **Experiment observation**: a manual note or manual contact attempt within an experiment, with who and when.
- **Experiment decision**: pass, fail, inconclusive or extend, with the rationale, a fallback if named, the criterion counts at that moment, who and when.
- **KPI target**: a source target for a KPI. It holds the value, its status (hypothesis, measured or replaced), its source, a review time and the earlier values.
- **Saved report**: a learning-question report with its filters, owned by the system or by a person.
- **CRM link**: for an opportunity, the CRM's reference and the push status of each change.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For a fixed synthetic event set, 100% of funnel steps and KPIs equal an independent count of the underlying records, with 0 differences.
- **SC-002**: 0 experiment decisions are recorded by the system or by an AI actor. "Pass" is refused in 100% of cases where any criterion is not met or incomplete.
- **SC-003**: 100% of stage changes have who, when, from, to and a reason in the history. 0 opportunities show a deal value or close probability that a person did not record as buyer-confirmed with evidence.
- **SC-004**: Every KPI and report can be filtered by period, ICP and offer, and 100% show the filters applied and the time they were computed.
- **SC-005**: 100% of shown source targets carry a status label (hypothesis, measured or replaced). 0 targets are shown that the repository does not state.
- **SC-006**: Scenario A and B accounts reach the expected stages ("session held", then "qualified" or "deferred") from their recorded events, with no manual step other than the ones this spec requires from a person.
- **SC-007**: With the CRM connection off, 0 calls are made to a CRM. With a fake CRM on, each stage change is pushed exactly once and a CRM outage blocks 0 stage changes.
- **SC-008**: The Sales and service lead can read the Offer 1 validation experiment's status and record a decision in under five minutes. This is a screen design goal, checked by review of the screens rather than by an automated test.
- **SC-009**: Analytics over one year of synthetic data for 500 accounts show in under five seconds.
- **SC-010**: 0 suppressed or unsubscribed contacts are counted as contact attempts in any experiment or KPI.

## Assumptions

- **Opportunities and stages**
  - One open opportunity per account, rather than one per offer. Each offer's funnel is measured from its own records, so an account pursuing two offers is still counted correctly in both funnels.
  - The automatic stage mapping, the reason lists (loss, deferral, disqualification) and the role mapping are hypotheses (open question #61).
- **Commercial value**
  - The constitution and feature 008 forbid any computed or hypothesised value. A buyer-confirmed commercial value entered by a person with evidence is the only value the engine holds. No proposal pricing is created here.
  - "Proposal" marks that a proposal was sent; proposal content and pricing stay outside the engine.
- **Experiments**
  - "Plausible funding path" counts a funding path that is confirmed or hypothesised in feature 008.
  - "Name a specific delay and owner" counts participants with a recorded delay and owner in feature 007's workshop findings.
  - "Agree to scoping" counts accounts with a scoping call or scope request in feature 008.
  - The Buyer Review question set remains a placeholder (open question #3).
- **Data sources for analytics**
  - Analytics read only records other features already keep; nothing new is collected from buyers for analytics.
  - Research and AI costs come from the AI gateway's invocation records.
- **CRM**
  - No CRM is confirmed (open question #15). The adapter is built against a fake, with a real CRM chosen later. Without one, the pipeline is exported as a file.
- **Out of scope**
  - The operator dashboard and the home screen are feature 013. This feature provides the pipeline, experiment, outcome, analytics and report screens and their data.
- **Data**
  - Synthetic data only: the synthetic organisations and Scenarios A, B and C are the acceptance fixtures.
