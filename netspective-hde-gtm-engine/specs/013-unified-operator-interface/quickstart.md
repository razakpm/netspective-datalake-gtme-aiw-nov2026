# Quickstart: Unified Operator Interface and Reporting

**Feature**: 013-unified-operator-interface | **Date**: 2026-12-07

This guide covers how to run and validate the feature.

- **Data.** Synthetic only: the organisations of `docs/context/04-acceptance-scenarios.md` and Scenarios A, B and C.
- **Identity.** The browser tests mint an Auth.js session cookie from tokens the in-memory API issues for synthetic users; nothing signs in through a real identity provider.
- **What is sent.** Nothing reaches anyone: fake providers throughout.

## Prerequisites

- Node.js 22 LTS and pnpm. Run `pnpm install` at the repository root.
- A browser for the end-to-end tests: `pnpm --filter @gtm/web exec playwright install chromium`.
- No new environment variable. The web app uses `API_BASE_URL` and `AUTH_SECRET` as today.

## Run

```bash
pnpm test                    # includes the web unit tests: badge mapping, manifest, tokens, tiles, tables, charts
pnpm test:contracts          # unchanged API contracts stay green
pnpm --filter @gtm/web generate:api   # regenerate the typed client; a test fails if the committed files are stale
pnpm test:e2e                # Playwright: Scenarios A to C, RBAC, accessibility, PHI, tablet (not in the default gate)
```

## Validation scenarios

| V | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| V1 | Home for an operator | Sign in as an operator over the fixed data | Tiles for next best actions, approvals they may read, workshops, capacity, overdue, experiment; each count equals its destination's | US1, FR-002 to FR-004, SC-004 |
| V2 | Home for an approver | Sign in as a campaign approver | Approvals for campaigns and claims; no pipeline or experiment tile | US1 AS2 |
| V3 | Overdue Offer 6 scoping | A held Offer 6 workshop with no scoping call, six business days ago | Under overdue follow-ups with the days overdue | US1 AS3, FR-002 |
| V4 | No rights | A user with no read right | The no-access page, no dashboard | US1 AS4 |
| V5 | One tile fails | Make one read fail | That tile shows a plain message; the others load | US1 AS5, FR-004 |
| V6 | Badges match the evidence | Open Scenario A's and B's account pages | Every value has exactly one badge matching its stored status | US2, SC-003 |
| V7 | Drill-down | Open a hypothesis, a fact and a buyer statement | Records resolve with status, source, date and contradictions; a purged one says so | US2 AS2, AS5 |
| V8 | Targets labelled | Open analytics and the experiment | Targets and thresholds labelled hypothesis, measured or replaced with source and review time | US2 AS4, FR-009 |
| V9 | Stakeholder workspace | Open an account's stakeholders | Roles and authority with badges; confirm only with the right | US3 AS3, FR-011 |
| V10 | Workspaces reachable | From an account, reach each of the eight workspaces | At most two selections each | US3, SC-009 |
| V11 | Scenario A | Run it through the screens | No direct API step; "recommend scoping" only after the SQL rule is met | US4 AS1, FR-016 |
| V12 | Scenario B | Run it through the screens | Unknowns shown as unknown; the go/no-go lists them | US4 AS2 |
| V13 | Scenario C | Download from the public page, then the operator screens | The follow-up waits for a person; nothing sent; funnel counts the download apart | US4 AS3 |
| V14 | Executive | Walk every route as the read-only executive | No `[data-mutates]`; buyer-confirmed values visible; analytics export works | US5, SC-002 |
| V15 | Direct write refused | As the executive, call each write route | 403 and one audited refusal each | US5 AS4 |
| V16 | Accessibility | axe on every route, desktop and 768 px | No serious or critical WCAG 2.2 AA violation | US6, SC-005 |
| V17 | Keyboard | Complete the main journeys with the keyboard alone | Reachable, visible focus, drawer returns focus | US6 AS2, FR-019 |
| V18 | Tablet | Every route at 768 by 1024 | No horizontal scroll, no unreachable control | US6 AS3, SC-006 |
| V19 | PHI | Seed a quarantined item and a patient-like reply; walk the routes | Neither appears in the DOM, a CSV or the console | US7, SC-007 |
| V20 | CSV | Export funnels, KPIs, pipeline and a report | Matches the screen; no address; no value column without the right | US7, SC-010 |
| V21 | Performance | 500 accounts, the home dashboard | First tiles under 3 seconds; one slow tile does not delay the others | SC-008 |
| V22 | Typed client | Change a contract file without regenerating | The generated-types test fails | R-03 |

## What was built (2026-12-08)

Every row above has a browser or unit test; the mapping and the measured times are in the progress notes of [tasks.md](tasks.md). Deviations from this guide: V11 and V12 drive the screens that exist and leave the long qualification chain to the feature 008 specs; V21 ran on the e2e stack's data rather than 500 accounts; V3 is covered by unit and integration tests, not a browser. Run the whole set with `pnpm test:e2e` from the engine root (desktop and tablet).
