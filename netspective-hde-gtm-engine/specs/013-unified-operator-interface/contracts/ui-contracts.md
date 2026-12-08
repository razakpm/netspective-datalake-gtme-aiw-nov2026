# UI Contracts: Unified Operator Interface and Reporting

**Feature**: 013-unified-operator-interface | **Date**: 2026-12-07

This feature adds **no API operation**. Its contracts are the interfaces between the shared UI layer, the screens, and the existing API. They are enforced by tests (named in the last column) and by the types generated from `specs/*/contracts/*.openapi.yaml`.

## 1. Workspace routes and the rights behind them

| Workspace | Route | Read right | Edit rights (controls only) | Test |
|---|---|---|---|---|
| Home | `/` | any read right in the manifest | none | `home.spec.ts`, manifest unit test |
| Target Account | `/accounts`, `/accounts/[id]/workspace` | `accounts.read` | `accounts.edit`, `hypotheses.edit`, `icp.assess`, `intent.decide` | `rbac.spec.ts` |
| Signal Feed | `/signals` | `signals.read` | `signals.record`, `signals.review` | `rbac.spec.ts` |
| Offer | `/offers`, `/capabilities`, `/claims` | `offers.read`, `capabilities.read`, `claims.read` | `offers.edit`, `capabilities.edit`, `claims.draft`, `claims.approve` | `rbac.spec.ts` |
| Workshop | `/workshops`, `/workshops/[id]`, `/requests` | `workshops.read`, `requests.read` | `workshops.edit`, `requests.review` | `rbac.spec.ts` |
| Stakeholder | `/stakeholders`, `/accounts/[id]/stakeholders` | `contacts.read` | `stakeholders.edit`, `evidence.record`, `contacts.edit` | `rbac.spec.ts`, `stakeholder.spec.ts` |
| Content & Campaign | `/content`, `/campaigns`, `/campaigns/approvals`, `/replies` | `content.read`, `campaigns.read`, `replies.read` | `content.edit`, `campaigns.edit`, `campaigns.approve`, `replies.triage`, `replies.approve` | `rbac.spec.ts` |
| Qualification / Opportunity | `/qualifications`, `/qualifications/[id]`, `/pipeline`, `/pipeline/[id]` | `qualification.read`, `opportunities.read` | `qualification.edit`, `qualification.confirm`, `opportunities.edit`, `opportunities.value.record` | `rbac.spec.ts` |
| Analytics | `/analytics`, `/experiments`, `/experiments/[id]`, `/next-best-actions` | `analytics.read`, `experiments.read`, `intent.read` | `analytics.targets.manage`, `experiments.manage`, `experiments.decide`, `intent.decide` | `rbac.spec.ts` |
| Administration | `/admin/*`, `/settings/email` | `users.manage`, `audit.read`, `jobs.read`, `webhooks.read`, `quarantine.review`, `email.settings.manage` | as their rights | `rbac.spec.ts` |

The read-only executive holds the read rights above and none of the edit rights.

## 2. Dashboard tiles

| Tile | Right | Existing read | Filter (shared with the destination) | Destination |
|---|---|---|---|---|
| Next best actions | `intent.read` | `listNextBestActions` | `state=open`, `sort=urgency` | `/next-best-actions` |
| Campaign approvals | `campaigns.read` | `listCampaigns` | `state=awaiting_approval` | `/campaigns/approvals` |
| Claim approvals | `claims.read` | `listClaims` | `status=in_review` (and `needs_review`) | `/claims` |
| Reply approvals | `replies.read` | `listReplies` | drafts awaiting approval (see gap 1) | `/replies` |
| Signals to review | `signals.read` | `listSignals` | `reviewStatus=pending` | `/signals` |
| Workshops this week | `workshops.read` | `listWorkshops` | `state=booked`, then the business week in the browser | `/workshops` |
| Capacity | `offers.read` | `listOffers`, `getOfferCapacityStatus` | the current period | `/offers` |
| Overdue follow-ups | `qualification.read`, `intent.read` | `listDueScopingCalls`, `listNextBestActions` | scoping past 5 business days; actions past their review date | `/qualifications`, `/next-best-actions` |
| Experiment status | `experiments.read` | `listExperiments`, `getExperiment` | the Offer 1 validation first | `/experiments` |

**Gaps to confirm at implementation** (each handled as an additive, read-only change to the owning feature only if needed):

1. `listReplies` returns reply summaries; if a summary does not say whether a draft awaits approval, add the filter value `awaiting_approval` to `GET /replies` (feature 010).
2. `listWorkshops` has no date filter; the dashboard filters the `booked` list in the browser. If that list is large, add `scheduledFrom` and `scheduledTo` (feature 007).

## 3. Evidence badge mapping

| Stored status (vocabulary) | Label |
|---|---|
| `buyer_confirmed` (signals, intent) | Buyer-confirmed |
| `observed` (signals, intent) | Observed |
| `ai_hypothesis` (signals, intent) | AI hypothesis |
| `derived_interpretation` (signals, intent) | Unconfirmed: derived interpretation |
| `unverified_assumption` (signals, intent) | Unconfirmed: unverified assumption |
| `contradictory` | Unconfirmed: contradicted |
| `unknown`, or no status | Unconfirmed: no status stored |
| qualification fact `confirmed` on buyer-side evidence | Buyer-confirmed |
| qualification fact `hypothesised` (a person's unverified statement) | Unconfirmed: unverified assumption |
| a hypothesis proposed by an assistant and not yet accepted | AI hypothesis |
| qualification fact `unknown`, `none` | Unconfirmed: no status stored |
| reply extract `confirmed` by a person | Buyer-confirmed |
| reply extract `suggested` | AI hypothesis |
| a fact recorded by a person, not confirmed by the buyer | Observed |

Test: `evidence-status.test.ts` fails if a value of `EVIDENCE_STATUSES` (`@gtm/domain`) or `INTENT_EVIDENCE_STATUSES` (`@gtm/ai-contracts`) has no row.

## 4. Evidence resolvers

| Reference kind | Existing read | Record shown |
|---|---|---|
| `signal` | `getSignal` | title, evidence status, source, observed date, review status |
| `hypothesis` | `getHypothesis` | statement, status, acceptance, confidence band |
| `icp_assessment` | `listAssessments` | ICP, fit status, assessed date |
| `qualification_fact`, `evaluation` | `getQualification` | fact, status, source, occurred date |
| `engagement_event` | `getAccountEngagement` | kind, category, strength, date |
| `buyer_statement`, `reply_extract` | `getReply` | the confirmed statement (already PHI-checked), who confirmed it, when |
| `workshop` | `getWorkshop` | offer, state, session date |
| `claim` | `getClaim` | wording, status, approvals |

A kind with no resolver shows its kind and id and "details not available here"; an implementation task lists any such kind found when the screens are migrated.

## 5. Mutating control convention

- Every control causing a non-GET call is a `MutatingAction` (`data-mutates="true"`), rendered only with its right.
- A static test fails a screen that calls a non-GET client method outside a `MutatingAction`.
- The executive test asserts `document.querySelectorAll('[data-mutates]').length === 0` on every manifest route.

## 6. CSV exports

| Screen | API read | Link text | Rule |
|---|---|---|---|
| Analytics funnels | `getOfferFunnels` `format=csv` | Export funnels as CSV | same filters, computed-at line |
| Analytics KPIs | `getKpis` `format=csv` | Export KPIs as CSV | same filters |
| Pipeline | `listOpportunities` `format=csv` | Export CSV | no value column without the value right |
| Reports | `runReport` `format=csv` | Export as CSV | same rows and filters |

Test: the CSV equals the screen's rows and filters and has no address.

## 7. Accessibility checks (the contract for every route)

- `@axe-core/playwright` with `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa` reports no `serious` or `critical` violation, at desktop and at 768 pixels.
- No horizontal page scroll at 768 pixels; every manifest control reachable.
- The main journeys complete with the keyboard alone; focus is visible and returns to the trigger when the drawer closes.
