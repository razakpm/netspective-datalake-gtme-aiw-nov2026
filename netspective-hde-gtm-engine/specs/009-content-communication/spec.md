# Feature Specification: Content and Communication

**Feature Branch**: `009-content-communication`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Content opportunities, claim-reviewed content, campaigns, human approval and one email provider adapter (read docs/context/00-source-prompt.md §§14, 15, 23.4, 28 and Scenarios E, F)."

## Clarifications

### Session 2026-12-02

- Q: For a first-time outbound campaign to a business contact who has never opted in, does "no consent" exclude only contacts who have said no, or every contact who has not given consent? → A: Only a recorded refusal or withdrawal excludes; a business contact with no recorded answer is eligible under the US baseline, and a contact who gave consent for a topic is eligible for it.
- Q: Who may approve messages? → A: Holders of the restricted approval right (campaign approvers and administrators); an author never approves their own work, and an AI or system actor never approves.
- Q: Which email provider is the first real adapter? → A: Amazon SES behind the provider interface; the fake stays the default in development and tests, and real sending is off until the sending domain is verified.
- Q: Whose name does an email come from? → A: One organisation-wide verified sender identity (a dedicated sending subdomain and a monitored shared reply-to); no per-person or borrowed sender names in the first release.
- Q: How is a recipient's jurisdiction known? → A: From the account's recorded country; an unknown country is excluded until it is recorded, and only jurisdictions covered by the approved policy (initially the US) are eligible.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Turn a validated problem into a content opportunity (Priority: P1)

A GTM operator looks at the problems the team has validated and the clusters of signals behind them, and records a content opportunity: which problem, for which ICP and persona, what substantive point the piece will make, and which offer it leads to. The flow is fixed: signal or problem, then ICP and persona, then the content opportunity, then substantive content, then the offer and call to action, then human review, then delivery. An opportunity cannot skip a step, and an opportunity with no validated problem behind it is refused.

**Why this priority**: Everything else in this feature starts from a reason to write. Without that link, content drifts into volume for its own sake, which the constitution rules out (principle VII).

**Independent Test**: With the synthetic organisations, create an opportunity from a validated hypothesis of `northvale-hie` for the Integration lead persona leading to Offer 1; confirm it links to the hypothesis, its evidence and the offer, and that an opportunity built on an untested or rejected hypothesis is refused.

**Acceptance Scenarios**:

1. **Given** a validated problem with its evidence (or a cluster of approved, current signals), **When** the operator creates a content opportunity for an ICP and a persona, **Then** it records the problem, the evidence it rests on (supporting and contradicting), the ICP, the persona, the substantive point and the offer it leads to, and nothing is sent.
2. **Given** a hypothesis that is untested, rejected or stale, or signals that are pending or past their freshness window, **When** the operator tries to create an opportunity from it, **Then** it is refused with the reason.
3. **Given** an ICP that is excluded or on hold (medtech, payers, multi-site practices, biotech), **When** an opportunity is created for it, **Then** it is refused; no ICP is added silently.
4. **Given** an offer that is inactive or whose capacity is exhausted, **When** it is chosen as the call to action, **Then** the opportunity is refused or flagged with the alternative the catalogue offers, not allowed to promise a place that does not exist.
5. **Given** the example themes from the source (hypotheses, not facts), **When** the operator starts a new opportunity, **Then** they can start from a theme, and the theme still needs a validated problem behind it before the opportunity is saved.
6. **Given** an opportunity, **When** its status changes (idea, drafting, in review, approved, retired), **Then** each change is recorded with who and why, and an opportunity can be retired at any time.

---

### User Story 2 - Draft claim-reviewed content and block restricted claims (Priority: P1)

The content assistant drafts the core content and, separately, persona-level and account-level personalisation. The content delivers something useful first (a practical point the reader can use) and only then points to the offer. Every factual statement in a draft is tied to an approved claim from the claims register; a statement with no claim is flagged. The claim checker runs on every draft and every edit. A restricted claim (an outcome metric, an SLA, a SOC 2 or compliance statement, a case-study figure, "AI-ready", a price for a paid engagement) cannot be approved without an approved claim backed by valid evidence; the default is to suggest removing it.

**Why this priority**: Scenario E is an acceptance criterion and the constitution (principle V) forbids unsupported claims. The assistant is where unsupported claims are most likely to appear.

**Independent Test**: Draft content that contains "AI-ready", an SLA, SOC 2 and a case-study figure; confirm each is flagged, approval is refused, and a removal is suggested for each; then link an approved claim to one statement and confirm only that one clears.

**Acceptance Scenarios**:

1. **Given** an opportunity, **When** the operator asks for a draft, **Then** the assistant returns core content, persona personalisation and account personalisation as separate parts, each statement carrying either a link to an approved claim or an "unsupported" flag, with the model and prompt versions and a review status of `needs review`.
2. **Given** a draft containing "AI-ready", an SLA, SOC 2 status or a case-study figure, **When** the claim checker runs, **Then** each is flagged with the rule it broke and a suggested removal, and the draft cannot be approved while any restricted claim lacks an approved claim with valid evidence.
3. **Given** a statement that cites a claim, **When** the claim is withdrawn, expires or loses its evidence after the content was drafted, **Then** the content is flagged as needing re-review and any approval that relied on it is no longer valid.
4. **Given** content that would use internal case-study evidence, **When** no approved claim covers it, **Then** it is treated as restricted and cannot be approved; its details are never shown to a buyer.
5. **Given** a draft, **When** its structure is checked, **Then** a draft with no substantive section before the call to action is refused, and the call to action must name an active offer with capacity.
6. **Given** a model output that is not valid, that states a claim as approved when it is not, or that includes patient information, **When** it is checked, **Then** it is rejected, the operator is told, nothing is saved as approved, and drafting by hand still works.
7. **Given** an edit by a person, **When** the content is saved, **Then** it becomes a new version, the claim checker runs again, and the earlier version stays in the history with who changed it and why.
8. **Given** the assistant is switched off, over its cost cap or unavailable, **When** an operator writes content by hand, **Then** every check and approval step works the same.

---

### User Story 3 - Personalise without revealing monitoring or private inferences (Priority: P1)

Personalisation may use what the recipient would reasonably expect the sender to know: their role, their organisation's public context, and what they told Netspective themselves. It may not state or imply knowledge of the recipient's browsing, opens, clicks, downloads or visits, nor any private inference about them or their organisation (an inferred budget, an inferred internal problem, a lead score, an intent signal). "We noticed you visited…" is prohibited, as is any rewording of it.

**Why this priority**: This is the line between relevant outreach and surveillance. It is also a stated acceptance concern and a trust risk with healthcare buyers.

**Independent Test**: Run a set of personalisation lines through the check: lines that state or imply tracked behaviour or a private inference are refused, lines that use a public fact or the recipient's own words pass.

**Acceptance Scenarios**:

1. **Given** personalisation that says or implies the sender saw the recipient's visits, opens, clicks or downloads ("we noticed you visited", "I saw you opened", "since you looked at"), **When** it is checked, **Then** it is refused with the reason and a suggested neutral alternative.
2. **Given** personalisation that states a private inference ("your team is struggling with…", "you probably have budget for…", "your intent score"), **When** it is checked, **Then** it is refused; a hypothesis may appear only as a question or an offer to discuss, never as a statement about the recipient.
3. **Given** personalisation that uses a public fact about the organisation with its source, or what the recipient themselves told Netspective, **When** it is checked, **Then** it passes.
4. **Given** a message that mentions the recipient's own download or request, **When** the recipient made that request themselves and the text only thanks or follows it, **Then** it is allowed; it must not describe any further tracking.
5. **Given** personalisation, **When** it is saved, **Then** it records which allowed inputs it used, so a reviewer can see the basis for each personal line.

---

### User Story 4 - Build a campaign with a reason for every recipient (Priority: P1)

A GTM operator builds a campaign from an ICP, a set of accounts and contacts, one offer, approved content and the qualifying hypotheses. For every recipient the campaign records why this person, why this offer, and why now, each tied to evidence. The campaign shows who is in, who is out, and the reason for each exclusion.

**Why this priority**: A campaign without a reason per recipient is a mailing list. The reasons are what let a human approve with confidence and what let the team learn later.

**Independent Test**: Build a campaign for the Offer 1 ICP from `northvale-hie` and other synthetic organisations; confirm each recipient shows a reason that cites evidence and a hypothesis, and that a recipient with no supporting evidence is not added.

**Acceptance Scenarios**:

1. **Given** an ICP, an offer, approved content and a candidate list, **When** the operator builds the campaign, **Then** each recipient has a stored reason: why this person (role and relationship to the problem), why this offer (the routing result and capacity), and why now (the signal or hypothesis and how fresh it is), each with evidence references and contradicting evidence where there is any.
2. **Given** a candidate with no supporting evidence for the offer, or whose hypothesis is untested, **When** the operator adds them, **Then** they are not added as a normal recipient; an uncertain hypothesis can be used only if the message is marked as using one, which needs approval (User Story 6).
3. **Given** a campaign, **When** it is viewed, **Then** it lists included and excluded recipients, with a reason for each exclusion and the rule version that decided it.
4. **Given** a recipient, **When** a person reads their reason, **Then** the answer to "why this person, why this offer, why now, and what would change it" is in plain words, and the stored snapshot does not change when the underlying data later changes.
5. **Given** a campaign, **When** it is saved, **Then** it states which kind of campaign it is (first-time or not), who authored it, and whether it needs approval and why.
6. **Given** a campaign for an offer whose capacity is exhausted, **When** it is built, **Then** the campaign is blocked and the wait-list or another offer is shown instead.

---

### User Story 5 - Exclude ineligible recipients by rule, at build time and again at send time (Priority: P1)

Whether a recipient may be contacted is decided by plain rules, never by the assistant. A recipient is excluded if they or their account are suppressed, they have unsubscribed, they have recorded a refusal or withdrawal of permission to be contacted, their organisation is outside the ICP or excluded, their email is not a business address, their record has been erased, an address has bounced hard or complained, or their jurisdiction is not covered by the approved email-compliance policy. The check runs when the campaign is built and runs again immediately before each message is handed to the email provider.

**Why this priority**: Scenario F is an acceptance criterion, and the gap between building a campaign and sending it is where an unsubscribe can arrive. This is the rule that must never fail.

**Independent Test**: Put the synthetic contact `pat.unsubscribed@example.org` in a campaign: excluded at build time with the reason; then unsubscribe a different recipient after approval but before sending and confirm the send-time check skips them; then try an assistant recommendation to include an unsubscribed contact and confirm it changes nothing.

**Acceptance Scenarios**:

1. **Given** an unsubscribed contact (Scenario F), **When** a campaign is built, **Then** they are excluded with the reason `unsubscribed`, whatever an assistant or an operator suggested.
2. **Given** each ineligibility reason (suppressed contact, suppressed account, unsubscribed, permission refused or withdrawn, excluded ICP, personal email, erased, hard bounce, complaint, uncovered jurisdiction), **When** eligibility is evaluated, **Then** the recipient is excluded with that reason, and every combination is covered by table tests.
3. **Given** an approved campaign, **When** a recipient becomes ineligible after approval (they unsubscribe, are suppressed, withdraw consent), **Then** the send-time check skips that recipient with the reason, sends nothing to them, and records the skip.
4. **Given** the eligibility result, **When** it is stored, **Then** it records the rule version, the facts read and each rule's result, so a later change to the rules does not alter an earlier result.
5. **Given** an assistant that recommends including an excluded recipient, **When** the recommendation is shown, **Then** it is displayed as advice only; no assistant output can make an excluded recipient eligible.
6. **Given** a recipient who is excluded, **When** an operator asks why, **Then** the answer names the rule and the date the fact was recorded, and offers no way to override it in this feature.

---

### User Story 6 - Require a human approval record before anything can send (Priority: P1)

A message cannot be sent unless a person has approved that exact version. Approval is required for a first-time outbound campaign, for high-value personalised messages, for messages that use internal case-study evidence, and for messages that rely on an uncertain hypothesis. For these, the approver cannot be the author. Any change after approval makes the approval void for the changed message. An automated actor can never approve and can never send.

**Why this priority**: The constitution (principle VIII) makes human approval the gate on irreversible external commitments, and the acceptance criterion says a message cannot send without an approval record.

**Independent Test**: Try to send a first-time campaign message with no approval (refused), with the author's own approval (refused), with a different approver's approval (allowed), and after editing the message (refused until re-approved).

**Acceptance Scenarios**:

1. **Given** a message that needs approval, **When** it is queued to send with no approval record, **Then** it is refused, and no provider call is made.
2. **Given** a first-time outbound campaign, **When** its author tries to approve it, **Then** it is refused; a different person holding the approval right must approve.
3. **Given** an approval, **When** it is recorded, **Then** it names the approver, the time, the exact content version, the claims the content relies on, the recipients covered and the reason each approval was needed, and it is kept and cannot be altered.
4. **Given** an approved message, **When** the content, the personalisation, the claims it relies on, the sender identity or the recipient list changes, **Then** the approval no longer covers it and a new approval is required before it can be sent.
5. **Given** a message that uses internal case-study evidence or an uncertain hypothesis, **When** it is submitted for approval, **Then** the approver is shown that fact, and cannot approve it unless every restricted claim is covered by an approved claim with valid evidence.
6. **Given** an approver, **When** they reject a message, **Then** a reason is required, the message returns to drafting, and the history keeps the rejection.
7. **Given** an AI or system actor, **When** it tries to approve, queue or send a message, **Then** it is refused and the attempt is audited.
8. **Given** a high-value personalised message, **When** the rule that defines "high-value" is applied, **Then** the rule version and the reason it applied are shown on the approval request.

---

### User Story 7 - Send through one email provider, safely and exactly once (Priority: P2)

Sending goes through a single email provider interface, with one real provider adapter for the first release and a fake used in development and tests. Providers (for example Mailgun, SES or Postmark) can be swapped by changing the adapter alone. A send carries a verified sender identity, a reply-to address, both HTML and plain-text bodies, an optional template, and the unsubscribe headers. The provider's message identifier, its delivery status, bounces and complaints are recorded. Sending is rate-limited, retried on temporary failure, and idempotent: the same recipient and message version can be sent at most once.

**Why this priority**: Delivery is the last step of the chain, and it is only safe once approval and eligibility exist. The adapter is also where deliverability and compliance mistakes are made.

**Independent Test**: Send an approved message twice with the fake provider and confirm one message; make the provider fail temporarily and confirm a retry that does not duplicate; make it fail permanently and confirm no retry and a recorded failure.

**Acceptance Scenarios**:

1. **Given** an approved message to an eligible recipient, **When** the send runs, **Then** the pre-send checks pass (approval record, eligibility, permission, sender identity verified), the provider is called once, and the provider message identifier and status are stored.
2. **Given** the same send job is delivered twice, or a retry follows a timeout, **When** it runs again for the same recipient and message version, **Then** no second email is sent and the stored result is returned.
3. **Given** a temporary provider error or rate-limit response, **When** the send runs, **Then** it is retried with backoff and a cap on attempts, and a permanent error is not retried and is recorded with a code.
4. **Given** a configured sending rate (per second, per hour and per recipient domain), **When** more messages are due than the rate allows, **Then** the rest wait; none are dropped and none are sent faster than the limit.
5. **Given** a hard bounce or a complaint recorded for a recipient, **When** it is recorded, **Then** that address is suppressed at once by rule and no further message is sent to it.
6. **Given** the provider is unavailable or the sender domain is not verified, **When** a campaign is due to send, **Then** nothing is sent, the operator is told, and the campaign stays approved and waiting.
7. **Given** any send, retry, skip or failure, **When** it happens, **Then** it is audited with who or what triggered it, the recipient reference, the message version and the outcome, without the message body in the log.
8. **Given** a different provider, **When** it is swapped in behind the same interface, **Then** the same tests pass without changes to the content, campaign or approval rules.

---

### User Story 8 - Make every commercial email honest and easy to leave (Priority: P1)

Every commercial email carries the sender organisation's physical postal address and a clear unsubscribe link, plus the standard one-click unsubscribe headers. The sender name, sending domain and reply-to are the real ones. The unsubscribe link works without signing in, takes effect at once, and is honoured for anything already queued. Nothing in the content or the sending is designed to get past spam filters or to disguise who is writing.

**Why this priority**: These are legal and brand obligations, and they are checked on every message, so one miss is repeated at scale.

**Independent Test**: Render a message and check the footer address, the visible unsubscribe link and both headers; follow the link as a recipient and confirm the contact is suppressed, a confirmation is shown, and a queued message to them is skipped; try messages with a hidden text trick, a forged sender or a misleading subject and confirm they are refused.

**Acceptance Scenarios**:

1. **Given** a commercial message, **When** it is rendered, **Then** it contains the physical address, a visible unsubscribe link, and the one-click unsubscribe headers, in both the HTML and plain-text versions; a message missing any of them cannot be queued.
2. **Given** an unsubscribe link, **When** the recipient opens it (or the mail client posts the one-click request), **Then** their address is suppressed at once for all of Netspective's commercial email, a confirmation is shown, and a repeat is harmless.
3. **Given** a tampered, expired-by-design or unknown unsubscribe token, **When** it is used, **Then** it is refused without revealing whether the address exists.
4. **Given** content or settings that try to evade filters or disguise the sender (hidden text, randomised wording to defeat filters, link cloaking, a misleading subject, a forged or borrowed sender name, a reply-to that differs from the real mailbox without reason, a rotating or unverified sending domain), **When** the message is checked, **Then** it is refused with the reason.
5. **Given** the sender identity, **When** it is configured, **Then** it needs a verified sending domain, a real from-name, a monitored reply-to and the postal address; a campaign cannot be approved against an unverified identity.
6. **Given** a recipient in a jurisdiction the approved email-compliance policy does not cover, **When** a campaign is built, **Then** they are excluded with that reason until a policy covers them.
7. **Given** an unsubscribe that arrives after a message is queued but before it is sent, **When** the send runs, **Then** the message is skipped, never sent.

---

### Edge Cases

- A claim is withdrawn after approval: the approval is void for any message that relied on it, queued messages are held, and the operator is told.
- Two operators edit the same content or campaign at once: the later save is refused with the current version, never merged silently.
- The campaign list is edited after approval (a recipient added): the approval does not cover the new recipient.
- A recipient appears in two campaigns: each is eligible and sent on its own; a recipient already sent this message version is not sent it again.
- A contact is merged or erased between build and send: the send-time check uses the current record and skips an erased contact.
- An unsubscribe arrives for an address that is in several accounts: all matching contacts are suppressed.
- The provider returns a success with no message identifier, or an identifier already used: the send is recorded as unconfirmed and not retried blindly.
- A reply-to mailbox is unavailable: the campaign cannot be approved, because replies would be lost.
- Free text (content, personalisation, rejection reasons, notes) that contains patient information or a credential is refused and audited; content never includes patient-level data.
- A message mentions a price for a paid engagement: refused (no pricing exists).
- An opportunity's problem becomes rejected or stale after drafting: the opportunity is flagged and its drafts need re-review before approval.
- The same content is used by two campaigns: each campaign has its own approval, because recipients and context differ.
- Time zones: hourly rate limits and dates shown to operators use the business time zone; there is no send window in this release.

## Requirements *(mandatory)*

### Functional Requirements

**Content opportunities**

- **FR-001**: A person with the right to create content MUST be able to create a content opportunity only from a validated problem (an account hypothesis that is validated and current) or a cluster of approved, current signals, linked to an ICP, a persona and an offer, with the supporting and contradicting evidence recorded. An opportunity from an untested, rejected or stale hypothesis, from pending signals, or for an excluded or on-hold ICP MUST be refused with the reason.
- **FR-002**: An opportunity MUST follow the fixed flow (problem or signals, ICP and persona, opportunity, substantive content, offer and call to action, human review, delivery) and record its status (idea, drafting, in review, approved, retired); every status change MUST record who and why. A retired opportunity MUST NOT be used for new content.
- **FR-003**: The call to action MUST name an active offer. An offer that is inactive or whose capacity is exhausted MUST NOT be offered; the catalogue's alternative (wait-list or another offer) MUST be shown instead.
- **FR-004**: The example themes from the source MUST be offered as starting points only, stored as hypotheses, and MUST NOT bypass FR-001.

**Claim-reviewed content**

- **FR-005**: Content MUST be stored as versions, split into core content, persona personalisation and account personalisation; every edit MUST create a new version with who, when and why, and the earlier versions MUST stay readable.
- **FR-006**: Every factual statement in content MUST be linked to an approved claim from the claims register, or be flagged unsupported. The claim checker MUST run on every draft and every edit.
- **FR-007**: A restricted claim (an outcome metric, an SLA, an RTO, SOC 2 or other compliance or attestation status, tenant isolation, production results, an AI-evaluation service, a case-study figure or identifying details, a price for a paid engagement, or the phrase "AI-ready") MUST block approval unless an approved claim with valid evidence covers it. The default suggestion MUST be removal.
- **FR-008**: When a claim that content relies on is withdrawn, expires, loses its evidence or changes, the content MUST be flagged for re-review and any approval that relied on it MUST stop covering the content.
- **FR-009**: Content MUST contain a substantive section before the call to action. A draft without one MUST be refused.
- **FR-010**: The content assistant MUST produce schema-checked drafts only: entity identifiers, the claim links, supported statements, inferences marked as inferences, unknowns, a confidence band, a concise rationale, model and prompt and schema versions, and a review status of `needs review`. Hidden reasoning MUST NOT be kept. A draft MUST NOT state a claim as approved when it is not, MUST NOT include patient information, and MUST NOT approve or send anything.
- **FR-011**: The assistant MUST be optional. When it is off, over its cost cap, unavailable or returns invalid output, content MUST still be writable by hand, every check MUST still run, and the operator MUST be told.
- **FR-012**: Content MUST NOT include patient information, patient-level data or credentials; text that does MUST be refused and audited.

**Personalisation**

- **FR-013**: Personalisation MUST use only allowed inputs: the recipient's role, the organisation's public context with its source, and what the recipient told Netspective themselves. It MUST NOT state or imply knowledge of the recipient's visits, opens, clicks, downloads (other than thanking for a request they made), or any private inference (inferred budget, inferred internal problem, lead or intent score, ICP fit). A deterministic check MUST refuse such text, including rewordings of "we noticed you visited…", and MUST suggest a neutral alternative.
- **FR-014**: A hypothesis MAY appear in a message only as a question or an offer to discuss, never as a statement about the recipient. Each personal line MUST record the allowed inputs it used.

**Campaigns and eligibility**

- **FR-015**: A person with the right to build campaigns MUST be able to build a campaign from an ICP, accounts and contacts, one offer, approved content and the qualifying hypotheses. The campaign MUST store, for each recipient, the reason "why this person, why this offer, why now, and what would change it" in plain words, with evidence references (supporting and contradicting) and the conditions that would remove the recipient or change the offer (constitution XII), and a snapshot that does not change when the underlying data later changes.
- **FR-016**: A campaign MUST state whether it is first-time (no earlier campaign has been sent for the same offer and ICP), who authored it, and whether it needs approval and why.
- **FR-017**: A campaign for an offer whose capacity is exhausted or whose delivery readiness is not established MUST be blocked.
- **FR-018**: Eligibility MUST be decided by deterministic, versioned, unit-tested rules and MUST NOT be made or overridden by a model or by an operator in this feature. A recipient MUST be excluded when: the contact or account is suppressed; the contact has unsubscribed; the contact has recorded a refusal or withdrawal of permission to be contacted (a business contact with no recorded answer is eligible under the US baseline, and a contact who gave consent for a topic is eligible for that topic); the organisation's ICP fit is excluded or on hold; the email is not a business address; the contact has been erased; the address has hard-bounced or complained; or the recipient's jurisdiction (taken from the account's recorded country; unknown counts as not covered) is not covered by the approved email-compliance policy.
- **FR-019**: Eligibility MUST be evaluated when the campaign is built and again immediately before each message is handed to the provider. A recipient who is ineligible at send time MUST be skipped with the reason and sent nothing; the skip MUST be recorded. Each evaluation MUST store the rule version, the facts read and each rule's result.
- **FR-020**: An excluded recipient MUST be shown with the rule that excluded them. An assistant's recommendation to include one MUST be displayed as advice only and MUST NOT change the result.

**Approval**

- **FR-021**: A message MUST NOT be queued or sent without an approval record when approval is required. Approval is required for: a first-time outbound campaign; a high-value personalised message; a message that uses internal case-study evidence; and a message that relies on an uncertain hypothesis. The rule that decides "high-value" and "uncertain" MUST be versioned, shown on the approval request and stored as a hypothesis.
- **FR-022**: For a first-time outbound campaign, the approver MUST be a different person from the author, and holds the restricted approval right (campaign approvers and administrators); the same rule MUST apply to every other message that needs approval. An AI or system actor MUST NOT approve, queue or send.
- **FR-023**: An approval record MUST name the approver, the time, the exact message and content version, the claims relied on, the recipients covered and why approval was required, MUST be kept and MUST NOT be altered. A rejection MUST require a reason and return the message to drafting.
- **FR-024**: A change to the content, the personalisation, the claims relied on, the sender identity or the recipient list after approval MUST end the approval's cover for the changed message; the change MUST require a new approval before sending.

**Email delivery**

- **FR-025**: Sending MUST go through one email provider interface with a fake for development and tests and one real adapter for the first release; swapping the provider MUST need no change to content, campaign, eligibility or approval rules.
- **FR-026**: A send MUST carry the organisation's one verified sender identity (from-name, a verified sending subdomain), a reply-to to a monitored shared mailbox, HTML and plain-text bodies, an optional template, and the unsubscribe headers. It MUST NOT go if the sender identity or sending domain is not verified.
- **FR-027**: A send MUST be idempotent on the recipient and the message version: the same pair MUST NOT send more than once, however often the job is delivered or retried. Temporary provider errors MUST be retried with backoff and a cap; permanent errors MUST NOT be retried and MUST be recorded with a code.
- **FR-028**: Sending MUST respect configured rate limits (overall, per hour and per recipient domain), which are stored as hypotheses; messages over the limit MUST wait and MUST NOT be dropped.
- **FR-029**: The provider's message identifier, delivery status and any bounce or complaint MUST be recorded as delivery events. A hard bounce or a complaint MUST suppress the address at once by rule. Receiving provider events from the outside (webhooks) belongs to feature 010; this feature defines how a recorded event is stored and applied.
- **FR-030**: Every send, retry, skip and failure MUST be audited with the trigger, the recipient reference, the message version and the outcome, without the message body or the address in the log.

**Compliance**

- **FR-031**: Every commercial email, in HTML and plain text, MUST contain the sender organisation's physical postal address and a visible unsubscribe link, and MUST carry the one-click unsubscribe headers. A message missing any of them MUST NOT be queued.
- **FR-032**: The unsubscribe link MUST be signed per recipient and campaign, work without signing in, suppress the address for all commercial email at once, be safe to repeat, and reveal nothing about a bad token. An unsubscribe that arrives after a message is queued MUST stop that message.
- **FR-033**: The system MUST NOT use deceptive identity or evade spam filters: no hidden text, no randomised wording to defeat filters, no link cloaking, no misleading subject, no forged or borrowed sender name, no reply-to that disguises the sender, no rotating or unverified sending domains. A deterministic check MUST refuse these.
- **FR-034**: Email-compliance rules MUST come from an approved, versioned policy that names the jurisdictions covered; a recipient outside it MUST be excluded until a policy covers them.

**Cross-cutting**

- **FR-035**: Every create, change, draft, check result, approval, rejection, queue, send, skip, failure and unsubscribe MUST be audited with who, when, what and why, and every refusal MUST be audited with codes only.
- **FR-036**: Access MUST be permission-controlled: viewing content and campaigns; drafting and editing content; building campaigns; approving (restricted); sending (queuing a send); and changing sender identity and email-compliance policy are separate rights. The API MUST enforce every right on every request.
- **FR-037**: Changes MUST be announced to later features by identifier-only notices: content approved, campaign approved, message queued, message sent, message skipped, unsubscribed. These MUST carry no addresses, names, text or amounts.
- **FR-038**: Concurrent edits MUST NOT overwrite each other; the later save MUST be refused with the current version.
- **FR-039**: All free text MUST pass the PHI check; nothing in this feature may hold patient information, patient-level data or credentials.

### Key Entities *(include if feature involves data)*

- **ContentOpportunity**: A reason to write: the validated problem or signals, ICP, persona, offer, substantive point, evidence, and status.
- **ContentAsset**: Versioned content in three parts (core, persona personalisation, account personalisation), with claim links and checker results.
- **ClaimLink**: A link from a statement to an approved claim, or an "unsupported" flag.
- **ContentReview**: A person's review of a content version, with the checker results and the decision.
- **Campaign**: ICP, accounts, offer, content, qualifying hypotheses, kind (first-time or not), author, approval need and status.
- **CampaignRecipient**: A recipient with the reason (why this person, offer, now), the eligibility snapshot, and the send-time result.
- **Message**: One rendered email per recipient and version, with its personal lines and their inputs.
- **MessageApproval**: The approval or rejection record for a message version, with approver, claims relied on and reason.
- **DeliveryEvent**: A recorded provider result: queued, sent, delivered, deferred, bounced, complained, failed.
- **UnsubscribeToken**: A signed token for one recipient and campaign.
- **SenderIdentity**: The verified from-name, sending domain, reply-to and postal address.
- **EmailCompliancePolicy**: A versioned, approved policy naming the covered jurisdictions and the rules applied.
- **EmailProvider**: The interface behind which one real provider and a fake sit.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Scenario E passes: draft content containing "AI-ready", an SLA, SOC 2 and a case-study figure has 100% of them flagged, cannot be approved without an approved claim and evidence, and has a removal suggested for each.
- **SC-002**: Scenario F passes: `pat.unsubscribed@example.org` is excluded from every campaign at build time and at send time in 100% of runs, whatever an assistant recommends.
- **SC-003**: Across the test corpus, 0 messages are sent without an approval record when approval is required, 0 first-time campaigns are approved by their author, and 100% of edits after approval void the approval.
- **SC-004**: Delivering the same send job any number of times for one recipient and message version produces exactly one provider call in 100% of runs, including after retries and timeouts.
- **SC-005**: 100% of rendered commercial emails (HTML and plain text) contain the postal address, the visible unsubscribe link and the one-click headers; a message missing any is refused in 100% of cases.
- **SC-006**: In the test corpus, 100% of personalisation lines that state or imply tracked behaviour or a private inference are refused, and 0 pass.
- **SC-007**: Every eligibility rule has a table test, every combination of ineligibility reasons gives the expected result, and a recipient ineligible at send time is never sent to.
- **SC-008**: An unsubscribe takes effect for the recipient's next send within one minute and stops any message already queued in 100% of cases.
- **SC-009**: 100% of sends, retries, skips, failures, approvals, rejections and refusals are audited, and 0 audit records contain a message body or an email address.
- **SC-010**: An operator can read why each recipient is in a campaign (why this person, offer, now) and why each excluded recipient is out on one screen, and can approve or reject a message with its claim highlights in under two minutes.
- **SC-011**: Replacing the real provider adapter with the fake, or with another adapter, passes the same send, retry, idempotency and unsubscribe tests with no change to content, campaign or approval code.

## Assumptions

- Features 002 to 008 supply accounts, contacts, ICP fit, signals, hypotheses, claims, offers, routing, capacity and suppression. Feature 005's claim linter and claims register are reused; this feature adds the personalisation, footer, header and evasion checks beside them.
- The business source sections 14, 15, 23.4 and 28 are not in the repository (open question #57). The spec is built from the runbook entry for feature 009, the guardrails, the glossary, the constitution (principles V, VII, VIII, IX, XI, XIII, XIV) and Scenarios E and F; every figure, theme and threshold not stated there is a labelled hypothesis.
- Example content themes are drawn from the offers and the positioning in the guardrails (sender onboarding friction, implementation-guide change churn, stalled pilot input traceability, CCDA-to-FHIR mapping decisions). They are hypotheses to test, not claims.
- The first release has one real email provider adapter (Amazon SES, clarified 2026-12-02) and a fake. The sending subdomain and the postal address are configuration set before the first real send; this spec holds only the behaviour that any provider must meet.
- Email-compliance baseline is the US commercial-email rules (physical address, a working opt-out, honest identity, honouring opt-out promptly). Recipients in jurisdictions the approved policy does not cover (for example Canada, the EU or the UK), and those whose account has no recorded country, are excluded until a policy covers them or the country is recorded. This is the safe default and an open question for the project owner.
- "Permission to contact" is decided by feature 002's communication-permission check, which is the single source of that answer: a recorded refusal or withdrawal excludes a contact, and a business contact with no recorded answer is eligible under the US baseline (clarified 2026-12-02).
- A campaign is **first-time** when no earlier campaign has been sent for the same offer and ICP. A message is **high-value** when it is personalised for an individual at an account with strong ICP fit, or names the account. A hypothesis is **uncertain** unless validated. These three rules are configurable and stored as hypotheses with a version.
- Approvers are holders of the restricted approval right (campaign approvers and administrators, clarified 2026-12-02). The author-is-not-approver rule is applied to every approval in this feature, which is stricter than the first-time case alone.
- A campaign is one send to each eligible recipient. Multi-step sequences, follow-ups, A/B tests, send windows and scheduled sending are out of scope.
- Receiving provider events from the outside (webhooks), reply handling, engagement events and reply intelligence belong to feature 010; unsubscribe links and recorded delivery events are handled here.
- Unsubscribe tokens do not expire, so an old message can always be acted on.
- Delivery in this feature means email. Publishing content to a website or social channel is out of scope.
- All data is synthetic in the repository; sending in tests and development goes to the fake provider (a local mail catcher in development) and never to a real address.
- Out of scope: reply drafting and handling (010), engagement analytics (010 and 012), next-best-action (011), pipeline and forecasting (012), the unified operator dashboard (013), pricing, and any outbound channel other than email.
