# Quickstart: Intent Assessment and Next Best Action

**Feature**: 011-intent-next-best-action | **Date**: 2026-12-04

How to run and validate the feature. Synthetic data only (the five accounts of `docs/context/04-acceptance-scenarios.md` and Scenario G); the assistant is the fake model; nothing is sent anywhere.

## Prerequisites

- Node.js 22 LTS and pnpm; `pnpm install` at the repository root.
- No new environment variable is required. Optional: `INTENT_AI=on` and `INTENT_AI_CAP` (the assistant, off by default); the fake model is used in tests.

## Run

```bash
pnpm test                 # unit tables (allowedActions, band, stage, urgency, fallback, verifier, cooldown, score, contracts)
pnpm test:integration     # state builder, evaluation, decisions, watcher, nightly run, scenarios
pnpm test:contracts       # every operation in contracts/intent.openapi.yaml
# the queue and the account panel run in the unit project (apps/web/test/*.test.tsx)
```

## Validation scenarios

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V1 | Assessment for `northvale-hie` | Seed northvale (strong ICP 1, supported friction hypothesis, approved signals); evaluate | Every dimension filled from its records with references and statuses; economic buyer and funding "unknown"; band and stage stated | US1 AS1, FR-001, FR-002 |
| V2 | Assessment for `summitcare-health` | Possible ICP 2, no demonstrated problem | Buyer-confirmed pain "none"; problem "unknown" or "suspected" without support; band low | US1 AS2, FR-004 |
| V3 | Assessment for `helixbio` | Excluded ICP | Fit "excluded" with the matched exclusion; stage `not_a_target` | US1 AS3 |
| V4 | Engagement is not intent | Only a download and opens | First-party engagement listed; buyer-confirmed pain and stage unchanged by it | US1 AS4, FR-003 |
| V5 | No upgrade by repetition | An assistant hypothesis names an economic buyer | Economic buyer stays as recorded in qualification | US1 AS5, FR-003 |
| V6 | Allowed actions table | Run `allowedActions` over the rule table | Each rule removes exactly its actions; "do nothing" always allowed; identical on repeat | FR-010, FR-011 |
| V7 | `summitcare-health` action | Evaluate | Research account or do nothing, with evidence references | US2 AS1, SC-001 |
| V8 | `helixbio` action | Evaluate | Do nothing or disqualify/defer; no offer, call or outreach allowed | US2 AS2, SC-001 |
| V9 | Scenario G | Offer 6 at capacity; evaluate every ICP 2 account | "invite to Offer 6" removed by `offer_full` everywhere; an alternative with explanation | US2 AS3, SC-002 |
| V10 | Offer with no limit | No capacity limit set on a session offer (Offer 1 or 6) | Offer action removed by `offer_full` with `capacity=no_limit_set`; Offer 5 (a download) stays allowed unless full | Edge case, FR-011 |
| V11 | Suppressed target | Contact unsubscribed | Every contact action removed for that contact; account-level actions remain | US2 AS4, FR-011 |
| V12 | Low confidence gate | Low band, otherwise eligible ICP 1 | Only research, verify ICP, enrich, do nothing; the rest removed by `low_confidence` | US3 AS1, SC-005 |
| V13 | Paid scope gate | SQL rule not met | "prepare paid scope" removed by `sql_not_met` | US3 AS2 |
| V14 | Confidence rises | Buyer confirms pain | Re-evaluation allows more actions; supersession recorded | US3 AS3 |
| V15 | Assistant within the set | Fake model chooses an allowed action with supplied evidence | Stored assisted, with model and prompt version | FR-013 |
| V16 | Assistant outside the set | Fake model chooses a removed action; cites unknown evidence; uses "AI-ready"; invalid shape | Each rejected and audited; fallback used with `fallback_reason` | US2 AS5, SC-004 |
| V17 | Assistant off | `INTENT_AI` off | Fallback choice with a template explanation, not assisted; every account gets an action | US2 AS7, SC-007 |
| V18 | Evidence required | An action without evidence | Refused by schema and database check | US2 AS6, SC-003 |
| V19 | Explanation answers the four questions | Any action | `why.this`, `why.now`, `why.person`, `why.wouldChange` present | FR-017 |
| V19a | Contradictory evidence linked | An account with a contradictory signal | The action's `contradicting_refs_json` lists it; the panel shows it | Constitution I |
| V20 | Accept | Operator accepts "invite to Offer 1" | Decision with owner and due date; nothing sent; `nba.decided` | US4 AS1, SC-008 |
| V21 | Reject | Reject without and with a reason | Without: refused `reason_required`; with: recorded; cooldown 30 days | US4 AS2, FR-026a |
| V22 | Snooze | Snooze 10 days; then 40 days | 10 accepted; 40 refused `snooze_too_far`; after the date the nightly run re-evaluates | US4 AS3 |
| V23 | Approval | A decide-only user accepts "prepare paid scope" | Refused `approval_required`, audited | US4 AS4 |
| V24 | Automated actors | AI or system actor decides | 403 `human_required` | US4 AS5 |
| V25 | Supersession on capacity | Open "invite to Offer 6"; Offer 6 fills | Superseded with reason `capacity` within one minute | US5 AS1, SC-006 |
| V26 | Supersession on unsubscribe | Contact unsubscribes | Open contact action superseded at once | US5 AS2, FR-027 |
| V27 | Expiry | Advance past the review date; nightly run | Action expired; a new one proposed; no open action past its date | US5 AS3, SC-006 |
| V28 | Accepted then changed or disallowed | Accept, then a new signal arrives; then the contact unsubscribes | Accepted action unchanged; first `inputs_changed_at` set and `nba.flagged` with `inputs_changed`; then flagged `no_longer_allowed` with the rule and `nba.flagged` | US5 AS4, FR-026 |
| V29 | Batching | Ten events for one account within seconds | One evaluation | US5 AS5, FR-024 |
| V30 | Go-live | Run the nightly run on a database with accounts and no assessments; run again | Every account evaluated once; no duplicate open actions | FR-027a |

## Acceptance scenario test

`apps/api/test/intent-scenarios.int.test.ts` runs over HTTP for the four acceptance criteria: `summitcare-health` → research or do nothing; `helixbio` → do nothing or excluded; a full Offer 6 never recommended; every action has evidence references that resolve to stored records.
