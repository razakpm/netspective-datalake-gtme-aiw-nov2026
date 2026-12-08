# Feature Specification: Unified Operator Interface and Reporting

**Feature Branch**: `013-unified-operator-interface`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "Unified operator interface and reporting (read docs/context/00-source-prompt.md §22 in full). Goal: one coherent internal UI over the screens built in 002–012, focused on decisions and evidence, plus dashboards. Workspaces (finish and unify): Target Account, Signal Feed, Offer, Workshop, Stakeholder, Content & Campaign, Qualification/Opportunity, Analytics. Home dashboard shows: NBA queue, approvals waiting (campaigns, claims, replies, signals), workshops this week, capacity, overdue follow-ups (incl. Offer 6 five-business-day scoping target), experiment status. Requirements: role-aware navigation; every AI-derived value visually labelled (AI hypothesis / buyer-confirmed / observed) with evidence drill-down; hypotheses and source targets labelled; accessible (WCAG 2.2 AA); keyboard friendly; responsive to tablet width; no PHI displayed; export of analytics as CSV. Acceptance criteria: canonical Scenarios A, B, C run end-to-end through the UI in Playwright; read-only executive sees dashboards but no edit controls."

**Source note**: the section the request names, §22 of the source prompt, is the open questions and assumptions register, not a description of screens. The screen requirements come from the runbook entry for Feature 013, the guardrails, the constitution, Scenarios A, B and C, and features 002 to 012. From §22 this feature takes: #3 (the Buyer Review question set stays a placeholder), #15 (no CRM sync by default; export to CSV), #20 (no price is shown), and #21 (designated approvers). Every list, label and threshold not stated in those sources is a labelled hypothesis (open question #62).

## Clarifications

### Session 2026-12-07

- Q: Does this feature add new business rules or data? → A: No. It adds no stage, rule, score or record of its own. It unifies navigation, shows what features 002 to 012 already decide, and adds read-only summaries (the home dashboard) over their public reads.
- Q: Which badge labels does "every AI-derived value" use? → A: The three the request names, which never overlap, plus one catch-all. "AI hypothesis" is a value an assistant inferred and no person has confirmed (the stored status `ai_hypothesis`, and nothing else). "Buyer-confirmed" is a buyer's own statement a person confirmed with evidence. "Observed" is a fact read from a source or recorded by a person, not confirmed by the buyer. Anything else that is not confirmed, a derived interpretation (which may be an analyst's), an unverified assumption, a contradicted value, or a value with no stored status, shows "Unconfirmed" with its exact stored status beside it (for example "Unconfirmed: derived interpretation"). Nothing is labelled "AI" unless an assistant inferred it, and nothing shows more strongly than its stored status.
- Q: Who sees the home dashboard, and does it differ by role? → A: Everyone with at least one read right. Each tile appears only when the person holds the right to read what it summarises; the read-only executive sees every tile they may read and no control that changes anything.
- Q: Does the interface replace the screens built so far? → A: It unifies them: the same screens are reached from one navigation, one dashboard and consistent badges and drill-downs. A screen is changed only to add labels, evidence drill-down, accessibility or tablet layout, or to fill a gap in a workspace.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One role-aware navigation and a home dashboard of what needs a decision (Priority: P1)

A person signs in and lands on a home dashboard. It shows what needs them today:

- the next best action queue (what is open, how urgent);
- approvals waiting, counted and listed by kind (campaign messages, claims, reply drafts, signals awaiting review);
- workshops this week;
- capacity for each offer in the current period;
- overdue follow-ups, including Offer 6 workshops past the five-business-day scoping-call target;
- the status of the Offer 1 validation experiment.

Each tile links to the screen where the work is done. The navigation is grouped into the eight workspaces and shows only what the person's rights allow. Hiding a link is a convenience: the API still refuses everything the person may not do.

**Why this priority**: It is the entry point to everything else and the first thing every role sees. Without it the screens of 002 to 012 remain a list of unrelated pages.

**Independent Test**: Sign in as an operator, a Sales and service lead, a campaign approver and a read-only executive over the same synthetic data. Check each tile's count against the underlying records, that each person sees only the tiles and links their rights allow, and that every tile link opens the right screen.

**Acceptance Scenarios**:

1. **Given** an operator with open next best actions, **When** they open the home page, **Then** the queue tile shows the count and the three most urgent, each linking to its action.
2. **Given** a campaign approver, **When** they open the home page, **Then** they see approvals waiting for campaigns and claims, and no tile for the pipeline or the experiment.
3. **Given** a held Offer 6 workshop with no scoping call six business days ago, **When** the service lead opens the home page, **Then** it appears under overdue follow-ups with the number of business days overdue.
4. **Given** a person with no read rights, **When** they sign in, **Then** they see the no-access page and no dashboard.
5. **Given** any tile, **When** its underlying read is unavailable, **Then** that tile shows a plain "could not load" message and every other tile still loads.
6. **Given** a read-only executive, **When** they open the home page, **Then** they see every tile they may read, and no button or link that creates, approves, decides, sends or changes anything.

---

### User Story 2 - Every AI-derived value is labelled, with its evidence one step away (Priority: P1)

Wherever the interface shows a value an assistant derived or a fact whose strength matters (a hypothesis, an ICP fit, a qualification fact, a signal, an extracted reply statement, an intent dimension), it carries one badge: AI hypothesis, Buyer-confirmed, Observed, or Unconfirmed (for anything not confirmed that an assistant did not infer, with its exact stored status beside it). The badge has text, not only colour. Selecting it, or the value, opens the evidence behind it: the records it was read from, with their status, source and date, and any contradicting evidence. Hypotheses and source targets are labelled as hypotheses wherever they appear.

**Why this priority**: The constitution forbids presenting an inference as a fact. This is the guarantee operators and approvers rely on to decide.

**Independent Test**: Open one account through Scenario A and one through Scenario B. For every value on the workspace, check it has exactly one badge, that the badge matches its stored evidence status, and that the drill-down lists evidence that resolves to real records.

**Acceptance Scenarios**:

1. **Given** a hypothesis proposed by an assistant and not yet accepted, **When** it is shown anywhere, **Then** it carries "AI hypothesis" and never "Observed" or "Buyer-confirmed".
2. **Given** Scenario B's buyer statement ("the pilot worked on demo data and failed on ours") confirmed by a person, **When** it is shown, **Then** it carries "Buyer-confirmed" and its drill-down shows who confirmed it and when.
3. **Given** a value with no stored evidence status, or one that is only a derived interpretation, an unverified assumption or contradicted, **When** it is shown, **Then** it carries "Unconfirmed" with its exact stored status (or "no status stored") beside it, and no other badge; a person's assumption is never labelled "AI hypothesis".
4. **Given** a source target (for example the 70% booked-to-held conversion) or an experiment threshold, **When** it is shown, **Then** it is labelled "hypothesis", "measured" or "replaced" with its source and review time.
5. **Given** an evidence drill-down, **When** a referenced record is no longer available or has been purged, **Then** it says so and the value still shows its badge.
6. **Given** a keyboard-only user, **When** they tab to a badge, **Then** it is focusable, its meaning is announced in words, and the drill-down opens and closes with the keyboard.

---

### User Story 3 - The eight workspaces are complete, consistent and reachable from the account (Priority: P1)

Each workspace is finished so an operator can do their job in it without going elsewhere to find context:

- **Target Account**: the profile, ICP fit, signals, hypotheses with evidence, unknowns, the current intent and next best action, offer recommendation, workshops and the opportunity, all on one page with links to the others.
- **Signal Feed**: signals across accounts with review state, freshness and evidence status.
- **Offer**: offers, versions, limitations and capacity.
- **Workshop**: intake, attendees, preparation brief, artifacts, findings and output.
- **Stakeholder**: the people at an account, their roles, authority status and the evidence for each; a workspace in its own right where today it is spread over other screens.
- **Content & Campaign**: content, claims and campaigns with their approval queues.
- **Qualification / Opportunity**: the qualification checklist and the opportunity with its history, outcomes and feedback.
- **Analytics**: funnels, KPIs, targets, reports and CSV export.

Every workspace has the same page structure (title, a one-line purpose, the work, then the evidence), the same way to filter and sort lists, and the same empty, loading and error states.

**Why this priority**: The unified interface is only unified if no workspace is a dead end. The Stakeholder workspace is the one the earlier features did not give its own page.

**Independent Test**: Starting from one synthetic account, reach all eight workspaces by link in at most two steps each, and complete one task in each (for example confirm a stakeholder's role, review a signal, record a note on a workshop).

**Acceptance Scenarios**:

1. **Given** an account page, **When** the operator looks for its stakeholders, workshops, qualification, opportunity and campaigns, **Then** each is one link away.
2. **Given** a workspace list, **When** it is empty, loading or failing, **Then** it shows a plain message in the same place and style as every other workspace.
3. **Given** a stakeholder with a role inferred but not confirmed, **When** the Stakeholder workspace shows it, **Then** the role carries "AI hypothesis" or "Observed" per its evidence, and "Buyer-confirmed" only when a person confirmed it with evidence.
4. **Given** a person who may read a workspace but not edit it, **When** they open it, **Then** every edit control is absent, not merely disabled.

---

### User Story 4 - Canonical Scenarios A, B and C run end to end through the interface (Priority: P1)

The three canonical scenarios of the acceptance document are run in a real browser against the running stack, using only the interface and synthetic data:

- **Scenario A**: from an imported HIE to an Offer 1 recommendation, an approved outreach, a booked and held workshop with three delay sources and who can fix each, qualification, and either a scoping recommendation (only if the SQL rule is met) or a deferral, with the outcome recorded.
- **Scenario B**: from an imported health system with a buyer-confirmed statement to an Offer 6 workshop tracing ten fields, a bounded go/no-go, a draft scope, and scoping, deferral or no action.
- **Scenario C**: a lead-magnet download from the public page, the account resolved, the download logged as first-party engagement (not intent), the routing recommendation waiting for a person, and the download-to-session path measured separately.

**Why this priority**: It is the acceptance criterion of the feature: the interface works end to end for the journeys the business cares about.

**Independent Test**: Run the three browser scenarios against a fresh synthetic database. Each passes, and each leaves the audit trail and analytics consistent with what the interface showed.

**Acceptance Scenarios**:

1. **Given** the synthetic Northvale HIE, **When** the operator follows Scenario A through the interface, **Then** every step is done from a screen (no direct API call), the badges match the evidence at each step, and "recommend scoping" is offered only after the SQL rule is met.
2. **Given** the synthetic Riverbend Health, **When** the operator follows Scenario B, **Then** unknowns are shown as unknown (not negative) and the go/no-go lists them.
3. **Given** a public download, **When** Scenario C runs, **Then** the follow-up appears in the request inbox and the dashboard as waiting for a person, nothing is sent, and the Offer 5 funnel counts the download apart from any later session.
4. **Given** any scenario step that needs approval, **When** the operator is not the approver, **Then** the interface does not offer the approval and the API would refuse it.

---

### User Story 5 - Read-only executive sees dashboards with no way to change anything (Priority: P1)

A read-only executive opens the home dashboard, the pipeline, the experiment and the analytics. They can read everything their rights allow, including the buyer-confirmed values they are permitted to see, and can export analytics. There is no edit, approve, decide, send, import or settings control anywhere they can reach, and attempting any change by other means is refused by the API and audited.

**Why this priority**: It is the second acceptance criterion and the safest way to give leadership visibility.

**Independent Test**: Sign in as the executive, walk every screen reachable from the navigation, and assert there is no control that changes state. Then call each write route directly and confirm a refusal.

**Acceptance Scenarios**:

1. **Given** the executive, **When** they open each of the eight workspaces, **Then** no form field, button or link whose purpose is to change something is present.
2. **Given** the executive, **When** they open the experiment, **Then** they see its evaluation and decision history but no decision form.
3. **Given** the executive, **When** they open the pipeline, **Then** the commercial value is shown (they hold that right) and no move, close or record control is.
4. **Given** the executive, **When** a write is attempted directly, **Then** it is refused and one refusal is audited.

---

### User Story 6 - Accessible, keyboard friendly and usable at tablet width (Priority: P2)

Every screen meets WCAG 2.2 level AA: text and controls have sufficient contrast, nothing relies on colour alone, every function works with a keyboard alone with a visible focus order, forms have labels and errors are announced, tables and badges are understandable to a screen reader, and targets are large enough. Layouts reflow to a tablet width (768 pixels) without horizontal scrolling or loss of function.

**Why this priority**: Required by the request, and a precondition for rolling the interface out beyond its builders.

**Independent Test**: Run an automated accessibility check on every screen and walk the main journeys with the keyboard alone and at tablet width.

**Acceptance Scenarios**:

1. **Given** any screen, **When** an automated accessibility check runs, **Then** it reports no serious or critical violation of WCAG 2.2 AA.
2. **Given** the home dashboard, **When** a keyboard user tabs through it, **Then** focus moves in reading order, every tile link and control is reachable, and focus is always visible.
3. **Given** a 768-pixel-wide window, **When** any workspace is opened, **Then** there is no horizontal page scroll and no control is hidden or unreachable.
4. **Given** an error on a form, **When** it appears, **Then** it is announced to assistive technology and tied to its field.

---

### User Story 7 - No PHI is ever displayed, and analytics export to CSV (Priority: P2)

Anywhere the interface might show free text (notes, reply text, quotes, findings, artifact names), it shows only text that has passed the PHI boundary, and it never shows a field the PHI guard has refused or held. Operators export the analytics (funnels, KPIs, reports, the pipeline list) as CSV with the same filters and figures as the screen, with no contact address, no patient-like data and no commercial value unless the person may see it.

**Why this priority**: PHI protection is a constitutional rule, and CSV export is the stated way to share analytics while no CRM is connected (open question #15).

**Independent Test**: Seed a synthetic held item (quarantined text) and a reply with patient-like text; check that neither appears on any screen, and that every CSV matches its screen and contains no address.

**Acceptance Scenarios**:

1. **Given** a quarantined item, **When** any screen would show it, **Then** it shows only that the item is held, never its content.
2. **Given** the analytics screen with filters applied, **When** the operator exports CSV, **Then** the file holds the same figures and filters, and a computed-at time.
3. **Given** a person without the commercial-value right, **When** they export the pipeline, **Then** the file has no value column.
4. **Given** any export, **When** it is opened, **Then** no cell holds an email address or a patient-like value.

---

### Edge Cases

- **A tile's source is slow or fails.** Each tile loads on its own and shows a plain message on failure; the page never waits on the slowest.
- **Counts in a tile and on its screen differ.** They cannot: both come from the same read with the same filters, and a test compares them.
- **A person has rights to a tile but not to its target screen.** The tile is not shown; it never links to a page the person cannot open.
- **A value has two statuses on different records.** The weaker status is shown, with the stronger one available in the drill-down, so a value is never shown as stronger than its weakest evidence.
- **A badge's colour is not perceivable.** The badge's text carries the meaning; colour is reinforcement only.
- **A very long list on a tablet.** Lists page, filter and sort, and keep headers and row actions reachable.
- **The dashboard at a business-day boundary.** "Workshops this week" and "overdue" use the business time zone and Monday-to-Friday business days, the same as feature 008.
- **A role with exactly one right.** The navigation shows that one workspace and nothing else, and there is no empty section.
- **A session expires mid-task.** The person is taken to sign in and returns to where they were; no half-entered text is shown to anyone else.

## Requirements *(mandatory)*

### Functional Requirements

#### Navigation and the home dashboard

- **FR-001**: The system MUST provide one navigation, grouped into the eight workspaces (Target Account, Signal Feed, Offer, Workshop, Stakeholder, Content & Campaign, Qualification / Opportunity, Analytics), plus the administration areas. An item MUST appear only when the person holds a right to read what it opens.
- **FR-002**: The system MUST provide a home dashboard as the landing page for anyone with at least one read right. It MUST show these tiles, each only to a person who may read what it summarises:
  - the next best action queue;
  - approvals waiting, by kind: campaign messages, claims, reply drafts and signals awaiting review;
  - workshops this week;
  - capacity per offer for the current period;
  - overdue follow-ups, including Offer 6 workshops past the five-business-day scoping-call target (feature 008);
  - experiment status.
- **FR-003**: Each tile MUST show a count, the most urgent few items, and a link to the screen where the work is done. A tile MUST NOT link to a page the person cannot open.
- **FR-004**: Each tile MUST load independently and show a plain message if its source fails, without blocking the others. A tile's count MUST equal the count on the screen it links to for the same filters.
- **FR-005**: The home dashboard MUST be built only from the owning features' existing reads. It MUST NOT introduce a business rule, score or stored record of its own.

#### Labels, evidence and hypotheses

- **FR-006**: Every value the interface shows that an assistant derived, or whose evidential strength matters, MUST carry exactly one badge: "AI hypothesis" (only a value an assistant inferred), "Buyer-confirmed" or "Observed", or "Unconfirmed" for any other status or none, shown with the exact stored status beside it. The badge MUST be text, not colour alone, and MUST be taken from the value's stored evidence status, never computed by the interface.
- **FR-007**: A badge or its value MUST open an evidence drill-down that lists the records the value was read from, each with its kind, status, source, date, and any contradicting evidence. A record that is no longer available MUST be shown as such.
- **FR-008**: Where a value rests on several records, the interface MUST show the weakest status and make the others available in the drill-down.
- **FR-009**: Every hypothesis, source target, threshold and rule-set value shown MUST be labelled as a hypothesis (or measured, or replaced) with its source and review time, as features 011 and 012 store them.
- **FR-010**: The interface MUST NOT show a price, a deal forecast, a weighted pipeline, a close probability, an unsupported claim, or the phrase "AI-ready". A buyer-confirmed commercial value MUST be shown only to a person who holds the right to see it.

#### Workspaces

- **FR-011**: The system MUST provide a Stakeholder workspace listing the people at an account with their roles, authority status and the evidence for each, with the same badges and drill-down, and with confirm and edit controls only for people who hold those rights.
- **FR-012**: The Target Account workspace MUST bring together, on one page, the account profile, ICP fit, signals, hypotheses with evidence and unknowns, the current intent assessment and next best action, the offer recommendation, and links to the account's stakeholders, workshops, qualification, opportunity and campaigns.
- **FR-013**: Every workspace MUST share one page structure, one way to filter and sort lists, and the same empty, loading and error states. Every list MUST support paging, filtering and sorting by the fields a decision depends on.
- **FR-014**: Edit controls MUST be absent, not merely disabled, for a person who lacks the right. The API remains the authority and MUST still refuse and audit any attempted change.

#### Scenarios

- **FR-015**: Scenarios A, B and C of the acceptance document MUST be executable through the interface alone, in a browser, against synthetic data, with no direct API call made by the test to perform a step.
- **FR-016**: The interface MUST NOT offer a "recommend scoping" action in Scenario A until the SQL rule is met, MUST show unknowns as unknown (not negative) in Scenario B, and MUST show a download in Scenario C as first-party engagement, never as intent or qualification.

#### Read-only executive

- **FR-017**: A read-only executive MUST see every dashboard tile and workspace they may read, the buyer-confirmed values they are entitled to, and the analytics export, and MUST see no control anywhere that changes state.

#### Accessibility, keyboard and tablet

- **FR-018**: Every screen MUST meet WCAG 2.2 level AA, including contrast, non-colour cues, labels, error announcement, focus visibility, target size and consistent navigation.
- **FR-019**: Every function MUST be operable with a keyboard alone, in a logical focus order, with no keyboard trap, and a way to skip repeated navigation.
- **FR-020**: Every screen MUST reflow to a 768-pixel width with no horizontal page scroll and no loss of function.

#### PHI and export

- **FR-021**: No screen may display PHI. Free text MUST be shown only after it has passed the PHI boundary, and held or quarantined content MUST be shown only as "held", never its content.
- **FR-022**: The interface MUST let a person export the analytics (funnels, KPIs, reports) and the pipeline list as CSV with the same figures, filters and computed-at time as the screen. An export MUST contain no contact address, no patient-like data and no commercial value unless the person may see it.

#### Observability and safety

- **FR-023**: The interface MUST NOT call a model, send a message, book a session or change any record by merely being viewed. Every state change still goes through the owning feature's rules and audit.
- **FR-024**: Opening the home dashboard and any workspace MUST be a read with no side effects, and MUST NOT write an audit record of success; a refused read MUST be audited as before.

### Key Entities *(include if feature involves data)*

- **Dashboard tile**: a read-only summary (a count, the few most urgent items, a link) over one owning feature's existing read. It stores nothing.
- **Evidence badge**: one of AI hypothesis, Buyer-confirmed, Observed or Unconfirmed, derived from a value's stored evidence status, with the exact stored status shown as its qualifier.
- **Evidence drill-down**: the list of records a value was read from, with kind, status, source, date and contradicting evidence.
- **Workspace**: a named group of screens for one kind of work, with a common structure and role-aware visibility.
- **Navigation item**: a link to a workspace screen, shown only to a person who may read it.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Scenarios A, B and C each complete through the interface in a real browser against synthetic data, with 0 steps performed by a direct API call.
- **SC-002**: A read-only executive can open every dashboard tile and every workspace they may read, and 0 controls that change state are present on any screen they can reach; every direct write attempt is refused and audited.
- **SC-003**: 100% of AI-derived or evidence-dependent values shown carry exactly one badge matching their stored status, and 100% of badges open a drill-down whose records resolve (or are shown as unavailable).
- **SC-004**: Every dashboard count equals the count on the screen it links to, for the same filters, for the fixed synthetic data set (0 differences).
- **SC-005**: An automated accessibility check finds 0 serious or critical WCAG 2.2 AA violations on every screen, and the main journeys can be completed with a keyboard alone.
- **SC-006**: Every screen has no horizontal page scroll and no unreachable control at 768 pixels wide.
- **SC-007**: 0 screens, exports or events show PHI, an email address in an export, a price, a forecast or the phrase "AI-ready" in the synthetic test data, including seeded quarantined and patient-like items.
- **SC-008**: The home dashboard shows its first tiles in under 3 seconds on the synthetic data set of 500 accounts, and one slow or failing tile never delays the others.
- **SC-009**: An operator can reach any of the eight workspaces for an account in at most two selections from the account page.
- **SC-010**: Every CSV export matches its screen (same figures, same filters, same computed-at time) and contains no contact address.

## Assumptions

- **No new business rules.** This feature adds no stage, rule, score or stored record; it composes the reads and screens of 002 to 012 (research will list any small read-only summary a tile needs, as earlier features did).
- **The source section is the open-questions register.** The screen requirements are taken from the runbook and the earlier features; §22 contributes the placeholders and defaults named in the source note.
- **The badges map to stored statuses.** "Buyer-confirmed" is the stored `buyer_confirmed` status; "Observed" covers `observed` and manually recorded facts; "AI hypothesis" is the stored `ai_hypothesis` status only; "Unconfirmed" covers `derived_interpretation`, `unverified_assumption`, `contradictory`, `unknown` and no stored status. The exact mapping is a labelled hypothesis (open question #62). Scenario B's "unknown is not negative" is a different thing: a field whose state is unknown in a workshop finding.
- **The business time zone and Monday-to-Friday business days** are those of feature 008. "This week" is the current Monday to Sunday in that zone.
- **Capacity** is shown per offer for the current period from feature 005's answer; a missing limit shows "limit not set".
- **Tablet width** means 768 pixels; phone layouts are out of scope.
- **Role mapping** follows the existing roles (operator, research analyst, technical reviewer, Sales and service lead, campaign approver, administrator, read-only executive). There is no new role or right unless research finds a read that no right covers (open question #62).
- **Browser tests** use synthetic data and a fake identity provider; signing in through a real identity provider is outside them.
- **Out of scope**: a CRM or BI export other than CSV, mobile layouts, notifications and email digests, user-configurable dashboards, and any new AI feature.
