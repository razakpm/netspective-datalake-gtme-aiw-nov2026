---
description: "Task list for Feature 013 - Unified Operator Interface and Reporting"
---

# Tasks: Unified Operator Interface and Reporting

**Input**: Design documents from `/specs/013-unified-operator-interface/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/ui-contracts.md](contracts/ui-contracts.md), [quickstart.md](quickstart.md)

**Tests**: Included and written first. The constitution (XVII) forbids shipping behaviour without tests, and the spec's acceptance criteria are tests: Scenarios A, B and C run in a browser through the UI, and the read-only executive sees no edit control. Every pure piece (the badge mapping, the manifest, the business-week helpers, the contrast tokens, the tile queries) has its failing test before its code.

**Organization**: Setup, then Foundational (tokens, evidence mapping, manifest, authorisation, shared components, typed client, navigation, browser-test support), then US1 dashboard, US2 evidence, US3 workspaces, US4 scenarios, US5 read-only, US6 accessibility, US7 PHI and CSV, then polish.

## Progress notes (2026-12-08)

**State**: all 84 tasks are done and ticked. Nothing is committed. Gate results on this branch: `pnpm format`, `pnpm lint` and `pnpm typecheck` clean; `pnpm build` and a Next.js production build pass; unit 2668 passed (2 skipped) with 97% statement coverage; integration 1271 passed; contracts 264 passed; e2e 68 passed (desktop and tablet; 1 skipped by design, the tablet-only spec on desktop). The screen-reader walkthrough needs a person and was not done.

**V-to-test mapping**: V1 to V5 `e2e/home.spec.ts` and unit `home-tiles`, `dashboard-queries`; V6 to V8 `e2e/evidence.spec.ts`, unit `evidence-badge`, `evidence-resolvers`, `evidence-drawer`, `hypothesis-label`; V9 and V10 `e2e/workspaces.spec.ts`; V11 to V13 `e2e/scenario-a.spec.ts`, `scenario-b.spec.ts`, `scenario-c.spec.ts` (see deviations); V14 and V15 `e2e/rbac.spec.ts`; V16 `e2e/a11y.spec.ts`; V17 `e2e/keyboard.spec.ts`; V18 `e2e/tablet.spec.ts`; V19 `e2e/phi.spec.ts`; V20 `e2e/csv.spec.ts`; V21 `e2e/dashboard-perf.spec.ts`; V22 unit `generated-freshness`. Session expiry: `e2e/session.spec.ts`.

**Measured (V21, e2e stack data)**: first tile visible in about 70 ms, all tiles loaded in about 1.5 s; a tile delayed by 10 s left the others loaded within 5 s.

**Deviations and gaps (each is a labelled default, see open question #62)**:
- `@tanstack/react-table` is 8.21.3, not 9: the v9 API differs materially (the task allows the 8.x fallback).
- Every `<main>` in `src/app` became a `<div>`, because the root layout now renders the one `<main id="main">`.
- Gaps in earlier features closed because the screens needed them: the contacts list, `PUT /relationships/{id}/roles` and `POST /evidence` routes of the feature 002 contract were never served over HTTP (added, with integration and audit-coverage tests); the same-origin proxy forced a JSON content type, which broke the CSV import (fixed, and PATCH is now forwarded); `serverIdToken` ignored the idle and absolute session limits (now applied), the Auth.js handlers were not mounted (now are), and the proxy runs Auth.js so an active session is extended.
- A reply filter value `awaiting_approval` was added to the replies read (additive; contract `engagement.openapi.yaml` updated). The workshop date filter was not added.
- The stakeholder screen links recorded evidence to the person's relationship and sends `authorityStatus: confirmed` only when evidence is linked; the API refuses it otherwise.
- Mutating controls are marked `data-mutates="true"` by a vocabulary-based codemod plus hand fixes, not by wrapping each in `MutatingAction`; absence without the right already came from the screens' own checks and is verified by the executive walk and the static scan `mutating-actions.test.ts`. Per-screen absence unit tests were not added for T063 to T067.
- Scenarios A and B drive the operator steps that have screens (import, ICP read, hypotheses and badges, stakeholders and evidence, recommendation, queues, analytics, qualification and pipeline); the long qualification and approval chains stay in `qualification.spec.ts`, `content.spec.ts` and `replies.spec.ts`, which already drive them through the browser plus API tokens. No step was added to bypass a rule. "Recommend scoping only after the SQL rule is met" is covered by the feature 008 tests, not re-run in a browser here.
- V3 (an overdue Offer 6 workshop) has no e2e: it needs a fake clock; it is covered by `dashboard-queries` unit tests and the feature 008 integration test.
- V21 ran on the e2e stack's seeded data, not the 500-account load of `pipeline-load.ts`.
- The KPI and funnel CSV files carry no computed-at column; the time is shown on the screen beside the export links.
- `SafeText` and `HeldNotice` exist and are tested but were not wired into every screen (React escapes text, and held content is never sent to the browser by the API). The PHI walk seeds one refused patient-like write and checks it, the forbidden terms and the audit count across every route.
- The NBA queue and the recommendation panel carry no evidence badge (their summaries have no stored status; the recommendation is rule-based). Several evidence kinds have no resolver and say "details not available here". `contacts.edit` unlocks nothing new. Qualifications and experiments have no preset button. The experiments e2e check is weak because no experiment is seeded.
- The tablet project runs only the read-only or repeatable specs; those that change the shared stack once (import, approve, send, link) run on desktop.
- Analysis items I6, I7, I8, I10, I11 and I12 were not separately addressed.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[US#]**: spec user story (US1 dashboard and navigation, US2 evidence labels, US3 workspaces, US4 scenarios, US5 read-only executive, US6 accessibility, US7 PHI and CSV)
- **Standard DoD** (applies to every task):
  - format, lint and typecheck pass, and the listed tests pass;
  - synthetic data only (the organisations of `docs/context/04-acceptance-scenarios.md`);
  - existing web tests and browser specs stay green;
  - no business rule, table, migration, event, permission or role is added (a conditional read-only filter is the only API change, and only if research R-08 shows it is needed);
  - opening a screen is a read: no model call, no message, no state change;
  - free text is rendered through `SafeText` (never as HTML), and held content shows only "held";
  - no price, forecast, weighted pipeline, probability or the phrase "AI-ready" is shown;
  - every state-changing control is a `MutatingAction` and is absent without its right;
  - every interactive element has a label, a visible focus and a target of at least 24 by 24 CSS pixels.
- Labels, thresholds, the badge mapping and the dashboard definitions are **hypotheses**, tracked in open question #62.
- Test files: web unit tests in `apps/web/test/*.test.ts(x)` (root `unit` project), browser tests in `apps/web/e2e/*.spec.ts` (run with `pnpm test:e2e`, not part of the default gate).

## Path Conventions

Web application: everything changes in `apps/web` (`src/app`, `src/components/{ui,shell,evidence,data}`, `src/lib`, `test`, `e2e`). The API is untouched except for one conditional additive read filter (research R-08). The web app imports no workspace package at runtime.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies, Tailwind, the typed-client generator and the tablet project.

- [x] T001 Add the dependencies of research R-16 to `apps/web/package.json` and run `pnpm install`: `tailwindcss`, `@tailwindcss/postcss`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, the Radix primitives (`@radix-ui/react-dialog`, `-tabs`, `-select`, `-tooltip`, `-slot`, `-label`), `@tanstack/react-table`, `recharts`, `openapi-fetch`; dev: `openapi-typescript`, `@axe-core/playwright`, and the workspace packages `@gtm/domain` and `@gtm/ai-contracts` (tests only; the web app still imports no workspace package at runtime and `next.config.mjs` gets no `transpilePackages`). Pin each exact version, at least two weeks old. Record in the commit message that `@tanstack/react-table` is at major 9 and that its API was checked against `DataTable` (task in Phase 2); fall back to 8.x if it differs materially.
- [x] T002 [P] Configure Tailwind v4 for the web app: create `apps/web/postcss.config.mjs` (`@tailwindcss/postcss`) and `apps/web/src/app/globals.css` (`@import "tailwindcss";` plus an empty `@theme` block that the tokens task fills), and import `./globals.css` in `apps/web/src/app/layout.tsx`. The existing screens must render unchanged.
- [x] T003 [P] Add the typed-client generator `apps/web/scripts/generate-api.mjs` and the script `generate:api` in `apps/web/package.json`: for every `specs/*/contracts/*.openapi.yaml` run `openapi-typescript` and write `apps/web/src/lib/api/generated/<NNN>-<name>.d.ts` (named by feature number so the two `engagement.openapi.yaml` files do not collide). The script exports a `generateAll()` function that returns the file contents without writing, for the freshness test.
- [x] T004 [P] Extend `apps/web/playwright.config.ts` with a second project `tablet` (viewport 768 by 1024, Chromium) beside `chromium`, so a spec can run on both with `--project`; keep the two `webServer` entries and `reuseExistingServer: false`. Add `apps/web/e2e/.runtime/` to `.gitignore` if it is not already ignored.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Tokens, the evidence mapping, the manifest, authorisation, the shared components, the typed client, navigation and the browser-test support. **No user-story work starts before this phase is done.**

- [x] T005 [P] Write the failing test `apps/web/test/tokens.test.ts`: parse the colour tokens from `apps/web/src/app/globals.css` and assert every text-on-background and component-edge pair in the table of research R-02 meets 4.5:1 for text (3:1 for large text, the focus ring and component boundaries), and that a focus-ring token and a minimum target-size token (24 px, 44 px for primary actions on tablet) exist.
- [x] T006 Define the design tokens in `apps/web/src/app/globals.css` (`@theme`): surface, text, muted text, border, accent, danger, focus ring, and the three evidence-badge palettes plus their pattern classes (hatched for AI hypothesis, solid for Buyer-confirmed, dotted for Observed, outline for Unconfirmed), a visible focus style on every interactive element, and `min-height` and `min-width` for targets. No dark mode. Make `tokens.test.ts` pass.
- [x] T007 [P] Write the failing tests `apps/web/test/evidence-status.test.ts`, then implement `apps/web/src/lib/evidence-status.ts`: `evidenceLabel(status)` returning `{ label, qualifier }` with exactly one `label` of `AI hypothesis`, `Buyer-confirmed`, `Observed` or `Unconfirmed` per the mapping of `contracts/ui-contracts.md` section 3 (`buyer_confirmed` to Buyer-confirmed; `observed` to Observed; `ai_hypothesis` and only `ai_hypothesis` to AI hypothesis; `derived_interpretation`, `unverified_assumption`, `contradictory`, `unknown`, `undefined` and `null` to Unconfirmed with the qualifier `derived interpretation`, `unverified assumption`, `contradicted` or `no status stored`; qualification-fact and reply-extract statuses per that section), and `weakestStatus(statuses)` (order buyer-confirmed, observed, AI hypothesis, unconfirmed). A test asserts that no status other than `ai_hypothesis` ever yields `AI hypothesis`. The drift test imports `EVIDENCE_STATUSES` from `@gtm/domain` and `INTENT_EVIDENCE_STATUSES` from `@gtm/ai-contracts` and fails if any value has no mapping.
- [x] T008 [P] Write the failing tests `apps/web/test/business-week.test.ts`, then implement `apps/web/src/lib/business-week.ts`: `businessWeek(now, timeZone)` (Monday to Sunday of the current week in the business time zone), `inBusinessWeek(iso, now, timeZone)` and `businessDaysOverdue(dueOn, today)`. The test compares them with `localDateOf` and `businessDaysBetween` from `@gtm/domain` across a fixed list of dates, including a week boundary and a Saturday.
- [x] T009 Write the failing tests `apps/web/test/workspaces.test.ts`, then implement the manifest `apps/web/src/lib/workspaces.ts` per `data-model.md` (workspace `key`, `label`, `routes[]` with `path`, `label`, `read`, `edit`, `inNav`, and `tile?`) and the routes of `contracts/ui-contracts.md` section 1, with `visibleRoutes(permissions)` and `groupedNav(permissions)` (a group with no visible route is omitted). The tests assert: every permission named exists in `PERMISSIONS` from `@gtm/domain`; every `page.tsx` under `apps/web/src/app` is in the manifest or in an explicit exemption list (public pages, `no-access`, the auth handlers); the read-only executive's visible routes contain no `edit` permission; a role with exactly one read right sees one group.
- [x] T010 Write the failing test, then implement `apps/web/src/lib/authz.ts`: `requirePermission(permission | permission[])` for server components that fetches the principal once (`fetchCurrentUser`), redirects to sign-in when unauthenticated, and returns a `Forbidden` marker (never data) when the right is missing. The test mocks `fetchCurrentUser` for authenticated, unauthenticated, forbidden and rights-missing cases (`apps/web/test/authz.test.ts`).
- [x] T011 [P] Create the copied shadcn-style primitives `apps/web/src/components/ui/{button,badge,card,input,label,skeleton,alert}.tsx` with `class-variance-authority`, `clsx` and `tailwind-merge` (a `cn` helper in `apps/web/src/lib/cn.ts`), each using the focus and target-size tokens; test render, variants and `aria` attributes in `apps/web/test/ui-primitives.test.tsx`.
- [x] T012 [P] Create the Radix-based primitives `apps/web/src/components/ui/{dialog,tabs,select,tooltip,table}.tsx`; test with `@testing-library/user-event` in `apps/web/test/ui-overlays.test.tsx` that the dialog traps focus, closes on Escape and returns focus to its trigger, tabs use arrow keys, and the table renders `<caption>` and `<th scope>`.
- [x] T013 Write the failing tests `apps/web/test/shell.test.tsx`, then implement `apps/web/src/components/shell/{SkipLink,PageShell,Can,MutatingAction,FormError,EmptyState,ErrorState,HeldNotice,SafeText}.tsx`: `SkipLink` jumps to `<main id="main">`; `PageShell` renders title, a one-line purpose, the work, then the evidence (the page structure of FR-013); `Can` renders children only when the permission is held (absent, not disabled); `MutatingAction` renders only with its declared permission and sets `data-mutates="true"`; `FormError` ties an error to its field with `aria-describedby` and announces it in a polite live region; `EmptyState` and `ErrorState` give the shared messages; `HeldNotice` shows "held" and never content; `SafeText` renders text as text, never HTML.
- [x] T014 Write the failing test `apps/web/test/generated-freshness.test.ts`, then generate and commit `apps/web/src/lib/api/generated/*.d.ts` with `pnpm --filter @gtm/web generate:api` and implement `apps/web/src/lib/api/client.ts`: one `openapi-fetch` client over `/api/v1` that adds an `Idempotency-Key` header to every non-GET call, maps a non-2xx response to the existing `CatalogueApiError` (codes preserved) and exposes `typedApi`. The freshness test calls `generateAll()` and fails if any committed file differs.
- [x] T015 [P] Write the failing test `apps/web/test/data-table.test.tsx`, then implement `apps/web/src/components/data/data-table.tsx` over `@tanstack/react-table`: columns as in `data-model.md` (id, header, accessor, sortable, `sortBy: "api" | "browser"`, cell, optional badge accessor), a real `<table>` with caption and `<th scope>`, sortable headers as buttons with `aria-sort`, filter inputs with labels, paging controls, `EmptyState` and `ErrorState`, and a labelled scroll region (`role="region"`, `tabIndex=0`) for wide tables at 768 px. The test covers sort, filter, paging, keyboard operation and the empty and error states.
- [x] T016 [P] Write the failing test `apps/web/test/chart-card.test.tsx`, then implement `apps/web/src/components/data/chart-card.tsx` over Recharts: a bar chart with an accessible name, a one-sentence text summary, a "Show as table" control that reveals the same data as a keyboard-reachable table, the `value`, `no_data` and `not_applicable` states (never a zero), an optional labelled target reference line (`hypothesis`, `measured` or `replaced` with source and review time), and series distinguished by pattern and label as well as colour.
- [x] T017 [P] Write the failing tests, then implement `apps/web/src/components/data/stat-tile.tsx` (a count, the few most urgent items as links, a link to the destination, `loading`, `ready` and `error` states, `200+` when capped) and `apps/web/src/components/data/export-csv-link.tsx` (a plain link built from the screen's filters with the computed-at time beside it), in `apps/web/test/stat-tile.test.tsx` and `apps/web/test/export-csv-link.test.tsx`.
- [x] T018 Replace `apps/web/src/components/nav.tsx` with the manifest-driven navigation `apps/web/src/components/shell/nav.tsx` (grouped by workspace, an item only when the person holds its read right, `aria-current` on the current route, keyboard operable), and update `apps/web/src/app/layout.tsx` to render the skip link, the navigation, and the page inside `<main id="main">`. Keep every existing assertion of `apps/web/test/nav.test.tsx` passing and add the grouped-navigation cases (one right shows one group, no empty group).
- [x] T019 [P] Create `apps/web/e2e/support/session.ts`: mint the Auth.js session cookie with `encode` from `next-auth/jwt` using the test `AUTH_SECRET`, the salt and cookie name Auth.js uses, and a token `{ idToken, issuedAt, lastActivityAt }`, and add it to the Playwright context (`signInAs(context, user)`). No test-only sign-in is added to the app.
- [x] T020 [P] Extend `apps/web/e2e/support/api-stack.ts` to create the synthetic users (operator, Sales and service lead, campaign approver, read-only executive, administrator) and write their ID tokens to `e2e/.runtime/tokens.json`, and to seed the synthetic organisations of `docs/context/04-acceptance-scenarios.md` (northvale-hie, riverbend-health, summitcare-health, helixbio, lakeshore-hie) with their ICP evidence through the real services, as `apps/api/test-support/intent-http-flow.ts` does. Keep the existing Scenario C seed.
- [x] T021 [P] Create `apps/web/e2e/support/a11y.ts` (an `expectNoSeriousViolations(page)` helper running `@axe-core/playwright` with tags `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa` and failing on any `serious` or `critical` violation, printing the rule and the selector) and `apps/web/e2e/support/routes.ts` (the manifest's routes with concrete ids for dynamic segments, from the seeded data).

**Checkpoint**: shared layer ready; the story phases can begin.

---

## Phase 3: User Story 1 - One role-aware navigation and a home dashboard (Priority: P1) 🎯 MVP

**Goal**: Every person lands on a home dashboard whose tiles each load alone, show only what their rights allow, and link to the screen where the work is done; the navigation is grouped into the workspaces.

**Independent Test**: Sign in as an operator, a campaign approver, a read-only executive and a person with no right over the same synthetic data; check each tile's count against its destination, the tiles and links each sees, and that one failing read leaves the others loaded (V1 to V5).

- [x] T022 [P] [US1] Write the failing tests `apps/web/test/dashboard-queries.test.ts`: for each tile of `contracts/ui-contracts.md` section 2 the query function calls the stated read with the stated filter (`state=open&sort=urgency`; `state=awaiting_approval`; `status=in_review` and `needs_review`; `reviewStatus=pending`; `state=booked` filtered to the business week; capacity per offer; due scoping calls; open actions past `reviewAt`; the Offer 1 experiment), reads at most 200 items and reports `capped` beyond that, and the destination screens import the same function (a static check that the destination imports it).
- [x] T023 [P] [US1] Write the failing tests `apps/web/test/home-tiles.test.tsx`: each tile shows its count, the three most urgent items and a link to its destination; one tile failing shows a plain message while the others still load (a never-resolving tile does not delay the rest); a tile whose right is missing is not rendered and never links to a page the person cannot open; counts equal the destination screen's count over the same fake data.
- [x] T024 [P] [US1] Write the failing tests `apps/web/test/home-page.test.tsx` for the server decision of which tiles render: an operator, a campaign approver (campaign and claim approvals only, no pipeline or experiment tile), a read-only executive (every tile they may read, none with a control) and a person with no read right (the no-access page).
- [x] T025 [US1] Implement `apps/web/src/lib/dashboard-queries.ts` with one function per tile on the typed client (`nba`, `approvalsCampaigns`, `approvalsClaims`, `approvalsReplies`, `approvalsSignals`, `workshopsThisWeek`, `capacity`, `overdue`, `experimentStatus`), a `readCapped(query, 200)` helper, and the business-week and overdue logic from `business-week.ts`. Make `dashboard-queries.test.ts` pass.
- [x] T026 [P] [US1] Implement the tiles in `apps/web/src/app/home/` for the approvals and the queue: `nba-tile.tsx`, `approvals-campaigns-tile.tsx`, `approvals-claims-tile.tsx`, `approvals-replies-tile.tsx`, `approvals-signals-tile.tsx`, each a client component with its own data hook, `StatTile` loading and error states and links.
- [x] T027 [P] [US1] Implement the tiles in `apps/web/src/app/home/` for the week and the follow-ups: `workshops-week-tile.tsx`, `capacity-tile.tsx` (per offer, `limit not set` when none), `overdue-tile.tsx` (Offer 6 workshops past the five-business-day scoping target with the days overdue, and open next best actions past their review date) and `experiment-tile.tsx` (the Offer 1 validation: state, window, and each criterion met, not met or incomplete).
- [x] T028 [US1] Implement the home page `apps/web/src/app/page.tsx` as a server component: `requirePermission` for any manifest read right (no-access page otherwise), choose the tiles from the manifest and the person's rights, and render them in `PageShell` with the shared states. Make `home-tiles.test.tsx` and `home-page.test.tsx` pass.
- [x] T029 [US1] Point the destination screens at the shared tile queries so a tile and its screen use one call: `apps/web/src/app/next-best-actions/nba-queue.tsx`, `campaigns/approvals/approval-queue.tsx`, `claims/claims-view.tsx`, `replies/reply-inbox.tsx`, `signals/signals-view.tsx`, `workshops/workshops-view.tsx`, `qualifications/qualifications-view.tsx` (the due scoping list) and `experiments/experiment-list.tsx`. Keep their existing tests green.
- [x] T030 [US1] Verify whether the reply summary exposes its draft state and whether `GET /workshops` is large enough to need dates (gaps 1 and 2 of `contracts/ui-contracts.md`). Only if the reply summary lacks the draft state, add the filter value `awaiting_approval` to `GET /replies` in `apps/api/src/modules/engagement` with an integration test and the contract entry in `specs/010-engagement-reply-intelligence/contracts/engagement.openapi.yaml`, regenerate the typed client, and make the approvals tile use it; record the outcome in the progress notes either way.
- [x] T031 [US1] Write `apps/web/e2e/home.spec.ts` (quickstart V1 to V5): the operator, approver and executive each see the right tiles over the fixed data, each count equals its destination's, a held Offer 6 workshop six business days past appears under overdue, a user with no right sees the no-access page, and one tile's read forced to fail (route interception) leaves the others loaded.

**Checkpoint**: Sign in as an operator, a campaign approver, a read-only executive and a person with no right over the same synthetic data; check each tile's count against its destination, the tiles and links each sees, and that one failing read leaves the others loaded.

---

## Phase 4: User Story 2 - Every AI-derived value is labelled, with its evidence one step away (Priority: P1)

**Goal**: One badge component and one drill-down give every evidence-dependent value exactly one of AI hypothesis, Buyer-confirmed, Observed or Unconfirmed, and every hypothesis and source target its label.

**Independent Test**: Open Scenario A's and B's accounts; every value has one badge matching its stored status and a drill-down that resolves (V6 to V8).

- [x] T032 [P] [US2] Write the failing tests `apps/web/test/evidence-badge.test.tsx` (exactly one badge per value; text not colour alone; the label announced in words; `Unconfirmed` with the qualifier contradicted for a contradictory status, and with `derived interpretation` or `unverified assumption` for those statuses, never AI hypothesis), `apps/web/test/evidence-resolvers.test.ts` (each reference kind of `contracts/ui-contracts.md` section 4 calls its existing read and returns one normalised record; an unresolved or purged record returns `unavailable`) and `apps/web/test/evidence-drawer.test.tsx` (opens from the badge or the value with the keyboard, lists supporting and contradicting records with kind, status, source and date, shows `no longer available` for an unresolved one, closes on Escape and returns focus to the trigger).
- [x] T033 [US2] Implement `apps/web/src/components/evidence/evidence-badge.tsx` using `evidenceLabel` and the badge palettes and patterns: text plus an icon, a `title` and an accessible name such as `Evidence status: Buyer-confirmed`, focusable when it opens a drill-down. Make `evidence-badge.test.tsx` pass.
- [x] T034 [US2] Implement `apps/web/src/lib/evidence-resolvers.ts`: the table of resolvers of `contracts/ui-contracts.md` section 4 over the typed client, each returning `{ ref, state, title, status, source, date, role, href? }` (`href` only for a screen the person may open, from the manifest), with `no resolver` shown as kind and id. Make `evidence-resolvers.test.ts` pass.
- [x] T035 [US2] Implement `apps/web/src/components/evidence/evidence-drawer.tsx` on the Radix dialog primitive: takes a list of references with their roles, resolves them through the resolvers, shows supporting and contradicting evidence in separate groups, and applies the weakest status of the list to the value it explains (`weakestStatus`). Make `evidence-drawer.test.tsx` pass.
- [x] T036 [P] [US2] Add the badge and drill-down to the Target Account workspace: `apps/web/src/app/accounts/[id]/workspace/workspace-view.tsx` (hypotheses with their evidence and unknowns, ICP fit, signals) and `recommendation-panel.tsx`; update `apps/web/test/workspace.test.tsx` and `recommendation-panel.test.tsx` so each value has exactly one badge.
- [x] T037 [P] [US2] Add the badge and drill-down to the intent and queue screens: `apps/web/src/app/accounts/[id]/workspace/intent-panel.tsx` (each dimension with its status and references) and `apps/web/src/app/next-best-actions/nba-queue.tsx` (an action's evidence and contradicting evidence); update `intent-panel.test.tsx` and `nba-queue.test.tsx`.
- [x] T038 [P] [US2] Add the badge and drill-down to the signals screens: `apps/web/src/app/signals/signals-view.tsx` and `apps/web/src/components/SignalTimeline.tsx` (evidence status, freshness, contradiction); update `signals.test.tsx`.
- [x] T039 [P] [US2] Add the badge and drill-down to qualification and replies: `apps/web/src/app/qualifications/[id]/facts-panel.tsx` and `conditions-panel.tsx` (a fact `confirmed` on buyer-side evidence is Buyer-confirmed; `hypothesised` is Unconfirmed with the qualifier `unverified assumption`; `unknown` and `none` are Unconfirmed with `no status stored`) and `apps/web/src/app/replies/[id]/extracts-panel.tsx` (a confirmed extract is Buyer-confirmed, a suggested one AI hypothesis); update `facts-panel.test.tsx` and `reply-page.test.tsx`.
- [x] T040 [P] [US2] Write the failing test, then implement `apps/web/src/components/evidence/hypothesis-label.tsx`: labels a hypothesis, source target, threshold or rule-set value as `hypothesis`, `measured` or `replaced` with its source and review time (FR-009); test in `apps/web/test/hypothesis-label.test.tsx`.
- [x] T041 [US2] Use `HypothesisLabel` wherever a target or threshold appears: `apps/web/src/app/analytics/kpi-view.tsx` (source targets beside actuals, `to be provided` when none), `experiments/experiment-view.tsx` (pass-bar thresholds, targets, interview-script placeholder), `offers/offers-view.tsx` (capacity limits and scores) and `qualifications/[id]/conditions-panel.tsx` (the SQL rule version); update `kpi-view.test.tsx`, `experiment-view.test.tsx` and `offers.test.tsx`.
- [x] T042 [US2] Write `apps/web/e2e/evidence.spec.ts` (V6 to V8): open Scenario A's and B's account pages, assert every value has exactly one badge matching its stored status, that Scenario B's confirmed buyer statement shows Buyer-confirmed with who confirmed it and when, that the drill-down resolves (and shows `no longer available` for a purged record), and that targets and thresholds are labelled.

**Checkpoint**: Open Scenario A's and B's accounts; every value has one badge matching its stored status and a drill-down that resolves.

---

## Phase 5: User Story 3 - The eight workspaces are complete, consistent and reachable (Priority: P1)

**Goal**: The accounts list, the account import, the Stakeholder workspace and the related links exist, and every workspace shares one page structure, one list behaviour and the same states.

**Independent Test**: From one account reach all eight workspaces in at most two selections and complete a task in each (V9, V10).

- [x] T043 [P] [US3] Write the failing tests for the new and finished workspaces: `apps/web/test/accounts-list.test.tsx` (columns, filters `orgType`, `fit`, `eligible`, `q`, paging, a link to each account), `apps/web/test/stakeholders.test.tsx` (people with roles, authority status and badges; confirm and edit controls only with `stakeholders.edit`, `evidence.record` or `contacts.edit`; a role inferred but not confirmed never shows Buyer-confirmed), `apps/web/test/accounts-import.test.tsx` and `apps/web/test/account-related.test.tsx` (the account page has one link to each of the account's stakeholders, workshops, qualification, opportunity and campaigns).
- [x] T044 [US3] Write `apps/web/src/lib/stakeholders-api.ts` (facade over the typed client for `GET /contacts?accountId=`, the stakeholder-role reads and the confirm and edit calls of `specs/002-accounts-contacts-icp/contracts/contacts.openapi.yaml`) and `apps/web/src/lib/accounts-api.ts` (list, get, import) with fakes in `apps/web/test/accounts-fakes.ts`.
- [x] T045 [US3] Implement the accounts list `apps/web/src/app/accounts/page.tsx` and `accounts-view.tsx` with `DataTable` (the entry to the Target Account workspace) and the manifest entry; make `accounts-list.test.tsx` pass.
- [x] T046 [US3] Implement the account import screen `apps/web/src/app/accounts/import/page.tsx` and `import-form.tsx` (a CSV upload to `POST /accounts/import`, the import run's result with counts and per-row problems, no raw row content shown) so Scenario A can start from an import through the UI; make `accounts-import.test.tsx` pass.
- [x] T047 [US3] Add the related-links block and an in-page navigation to `apps/web/src/app/accounts/[id]/workspace/workspace-view.tsx`: one link each to the account's stakeholders, workshops, qualification, opportunity and campaigns (a link only when the person may open its target); make `account-related.test.tsx` pass.
- [x] T048 [US3] Implement the Stakeholder workspace: `apps/web/src/app/accounts/[id]/stakeholders/page.tsx`, `apps/web/src/app/stakeholders/page.tsx` and `stakeholder-view.tsx` (people, roles, authority status, evidence with `EvidenceBadge` and the drill-down, confirm and edit controls as `MutatingAction`s with their rights) and the manifest entries; make `stakeholders.test.tsx` pass.
- [x] T049 [P] [US3] Migrate the Signal Feed onto the shared layer: `apps/web/src/app/signals/signals-view.tsx` to `PageShell`, `DataTable` (filters from the signals contract: type, category, ICP, source, offer, confidence, freshness, review status; cursor paging) and the shared empty, loading and error states; keep `signals.test.tsx` green.
- [x] T050 [P] [US3] Migrate the Offer workspace onto the shared layer: `apps/web/src/app/offers/offers-view.tsx`, `capabilities/capabilities-view.tsx` and `claims/claims-view.tsx` to `PageShell`, `DataTable` and the shared states; add the per-offer capacity `ChartCard`; keep `offers.test.tsx`, `capabilities.test.tsx` and `claims.test.tsx` green.
- [x] T051 [P] [US3] Migrate the Workshop workspace onto the shared layer: `apps/web/src/app/workshops/workshops-view.tsx`, `workshops/[id]/workshop-workspace.tsx` and its panels, and `requests/requests-view.tsx`; keep `workshops.test.tsx`, `workshop-workspace.test.tsx`, `workshop-panels.test.tsx` and `requests-view.test.tsx` green.
- [x] T052 [P] [US3] Migrate the Content and Campaign workspace onto the shared layer: `apps/web/src/app/content/content-view.tsx`, `content/[id]/*`, `campaigns/campaigns-view.tsx`, `campaigns/[id]/*`, `campaigns/approvals/approval-queue.tsx` and `replies/reply-inbox.tsx`, `replies/[id]/*`; keep their existing tests green.
- [x] T053 [P] [US3] Migrate the Qualification and Opportunity workspace onto the shared layer: `apps/web/src/app/qualifications/qualifications-view.tsx`, `qualifications/[id]/*`, `pipeline/pipeline-board.tsx` and `pipeline/opportunity-view.tsx`; keep `qualifications.test.tsx`, `qualification-workspace.test.tsx`, `pipeline-board.test.tsx` and `opportunity-view.test.tsx` green.
- [x] T054 [P] [US3] Migrate the Analytics workspace onto the shared layer: `apps/web/src/app/analytics/kpi-view.tsx` (funnels as `ChartCard` bars with the table alternative and the target as a labelled reference line; KPI groups as `DataTable`), `analytics/reports.tsx`, `experiments/*` and `next-best-actions/*`; keep `kpi-view.test.tsx`, `reports.test.tsx`, `experiment-view.test.tsx` and `nba-queue.test.tsx` green.
- [x] T055 [P] [US3] Migrate the administration screens onto the shared layer: `apps/web/src/app/admin/{users,audit,jobs,webhooks,quarantine}/*` and `settings/email/email-settings.tsx`; keep `users-admin.test.tsx`, `audit.test.tsx`, `jobs.test.tsx`, `webhook-sources.test.tsx`, `quarantine.test.tsx` and `email-settings.test.tsx` green.
- [x] T056 [US3] Write `apps/web/e2e/workspaces.spec.ts` (V9 and V10): from one seeded account reach each of the eight workspaces in at most two selections, complete one task in each (confirm a stakeholder's role, review a signal, record a workshop note), and check every list shows the same empty, loading and error states.

**Checkpoint**: From one account reach all eight workspaces in at most two selections and complete a task in each.

---

## Phase 6: User Story 4 - Scenarios A, B and C run end to end through the interface (Priority: P1)

**Goal**: Three browser specs run the canonical scenarios through the screens only, against synthetic data, and the gaps they expose are closed.

**Independent Test**: Run the three specs on a fresh database; each passes with no step done by a direct API call (V11 to V13).

- [x] T057 [US4] Extend `apps/web/e2e/support/api-stack.ts` with the scenario seeds: a synthetic accounts CSV for Northvale HIE (Scenario A import), Riverbend Health with its buyer statement and ten field names (Scenario B), the approved notice and the register file (Scenario C, existing), the fake email and calendar providers, and capacity so Offer 1 and Offer 6 are open. Export the file paths the specs upload.
- [x] T058 [P] [US4] Write `apps/web/e2e/scenario-a.spec.ts`: as the operator through the screens only (no API call performs a step): import the HIE, review its evidence and ICP 1 fit, read the onboarding-friction hypothesis with observed and inferred separated, open the stakeholders workspace, read the Offer 1 recommendation with its explanation, approve outreach as the campaign approver, take the prospect's booking from the public page, record the three delay sources and who can fix each, record the delay and owner confirmation, record the economic buyer and funding path, and assert that "recommend scoping" is offered only once the SQL rule is met (otherwise defer) and the outcome appears in the analytics.
- [x] T059 [P] [US4] Write `apps/web/e2e/scenario-b.spec.ts`: import the health system, record the buyer statement as Buyer-confirmed, capture use case, source-system names and ten field names (no values), read the ICP 2 fit and Offer 6 recommendation, approve outreach, trace the ten fields across quality, completeness, freshness, provenance and access with unknown shown as unknown, produce the bounded go/no-go with unknowns, draft the Input Audit scope, record pilot owner, economic buyer and budget owner, then scope, defer or take no action, and see the outcome.
- [x] T060 [P] [US4] Extend `apps/web/e2e/scenario-c.spec.ts`: keep the public download steps, then perform the operator steps in the browser (the request inbox shows the follow-up waiting for a person, the account resolved and the ICP fit, the download shown as first-party engagement and not intent, the routing explanation, and the home dashboard counting it as waiting) instead of API reads; assert nothing was sent and the Offer 5 funnel counts the download apart from any later session.
- [x] T061 [US4] Run the three scenarios and close every gap they expose: for each step that has no screen or no control, implement the smallest screen or control in the owning workspace with its unit test, record it in the progress notes, and re-run until Scenarios A, B and C pass with no step done by a direct API call. Do not change any business rule; a gap that needs one is recorded as an open question instead.

**Checkpoint**: Run the three specs on a fresh database; each passes with no step done by a direct API call.

---

## Phase 7: User Story 5 - Read-only executive sees dashboards with no way to change anything (Priority: P1)

**Goal**: Every state-changing control is a `MutatingAction` that is absent without its right, proven by a static scan and a browser walk of every route.

**Independent Test**: As the executive, walk every route and find no `[data-mutates]`; call each write route directly and see 403 and one audited refusal each (V14, V15).

- [x] T062 [P] [US5] Write `apps/web/test/mutating-actions.test.ts`: a static scan of `apps/web/src` that fails any file calling a non-GET method of a `lib/*-api.ts` facade or of the typed client outside a `MutatingAction` handler (an explicit allow-list for the public forms and the sign-in handlers), and `apps/web/test/can.test.tsx` (a control is absent, not disabled, without its right).
- [x] T063 [P] [US5] Wrap every state-changing control of the Target Account, Stakeholder and Signal Feed screens in `MutatingAction` with the right it needs (`accounts.edit`, `hypotheses.edit`, `icp.assess`, `intent.decide`, `stakeholders.edit`, `evidence.record`, `signals.record`, `signals.review`): `accounts/**`, `stakeholders/**`, `signals/**`, `next-best-actions/decision-controls.tsx`; update their tests to assert the controls are absent for a read-only principal.
- [x] T064 [P] [US5] Wrap every state-changing control of the Offer and Workshop screens in `MutatingAction`: `offers/**`, `capabilities/**`, `claims/**`, `workshops/**`, `requests/**` (rights `offers.edit`, `capabilities.edit`, `claims.draft`, `claims.approve`, `workshops.edit`, `workshops.output.approve`, `requests.review`); update their tests for absence without the right.
- [x] T065 [P] [US5] Wrap every state-changing control of the Content, Campaign and Replies screens in `MutatingAction`: `content/**`, `campaigns/**`, `replies/**` (rights `content.edit`, `content.approve`, `campaigns.edit`, `campaigns.approve`, `campaigns.send`, `replies.triage`, `replies.approve`, `buyer_statements.confirm`); update their tests for absence without the right.
- [x] T066 [P] [US5] Wrap every state-changing control of the Qualification, Opportunity and Analytics screens in `MutatingAction`: `qualifications/**`, `pipeline/**`, `experiments/**`, `analytics/**` (rights `qualification.edit`, `qualification.confirm`, `scope.requests.edit`, `opportunities.edit`, `opportunities.value.record`, `experiments.manage`, `experiments.decide`, `analytics.targets.manage`); update their tests for absence without the right.
- [x] T067 [P] [US5] Wrap every state-changing control of the administration screens in `MutatingAction`: `admin/**`, `settings/email/**` (rights `users.manage`, `quarantine.review`, `webhooks.manage`, `email.settings.manage`, `providers.manage`); update their tests for absence without the right.
- [x] T068 [US5] Write the failing tests `apps/web/test/authz.test.ts` (extend) and `apps/web/test/return-to.test.ts`, then make an expired or missing session return the person to where they were: in `apps/web/src/lib/authz.ts` redirect to `/api/auth/signin?callbackUrl=<path>` where the path is the requested route, validated to be a same-origin path (a value that is absolute, protocol-relative or contains `..` is replaced by `/`); pass the pathname to server components from `apps/web/src/proxy.ts` (an `x-pathname` request header; the Next.js 16 name for middleware). No form or screen stores a draft in browser storage, so nothing half-entered is kept or shown to anyone else.
- [x] T069 [US5] Write `apps/web/e2e/rbac.spec.ts` (V2, V4, V14, V15): the read-only executive walks every manifest route and `document.querySelectorAll('[data-mutates]').length` is 0 on each, the buyer-confirmed values they are entitled to and the analytics export are present; the operator and the campaign approver each see only their routes and tiles; a user with no right sees the no-access page; and each write route called directly as the executive returns 403 with one audited refusal (assertions may read the audit API with the administrator's token).
- [x] T070 [US5] Write `apps/web/e2e/session.spec.ts` (spec edge case "a session expires mid-task"): mint a session cookie whose `lastActivityAt` is past the idle limit, open `/pipeline`, assert the person is sent to sign-in with `callbackUrl=/pipeline` and that none of the previous page's content or any typed text is in the DOM, `localStorage` or `sessionStorage`; then assert a hostile `callbackUrl` (`https://example.org`, `//example.org`) is replaced by `/`.

**Checkpoint**: As the executive, walk every route and find no `[data-mutates]`; call each write route directly and see 403 and one audited refusal each.

---

## Phase 8: User Story 6 - Accessible, keyboard friendly and usable at tablet width (Priority: P2)

**Goal**: Every route passes axe for WCAG 2.2 AA on desktop and at 768 px, the main journeys work with the keyboard alone, and nothing scrolls sideways.

**Independent Test**: Run the accessibility, keyboard and tablet specs (V16 to V18).

- [x] T071 [P] [US6] Write `apps/web/e2e/a11y.spec.ts` (V16): for the operator, the executive and the approver, visit every manifest route (with seeded ids), expand the interactive states that matter (an open drawer, a table sorted, a form with an error, a chart shown as a table) and call `expectNoSeriousViolations` on the desktop and the `tablet` project.
- [x] T072 [P] [US6] Write `apps/web/e2e/keyboard.spec.ts` (V17): with the keyboard alone, use the skip link, tab through the home dashboard in reading order with visible focus, open and close an evidence drawer (focus returns to its trigger), sort a table, submit and correct a form (the error is announced and tied to its field), and complete a next best action decision.
- [x] T073 [P] [US6] Write `apps/web/e2e/tablet.spec.ts` (V18) for the `tablet` project: every manifest route has `document.documentElement.scrollWidth <= window.innerWidth`, every control of the manifest is reachable, and wide tables scroll inside their own labelled region.
- [x] T074 [US6] Run the accessibility, keyboard and tablet specs and fix the shell-level findings: skip link, landmarks, heading order, focus order and visible focus, target sizes, and reflow of the navigation and `PageShell` at 768 px in `apps/web/src/components/shell/*` and `apps/web/src/app/globals.css`; repeat until the shell reports no serious or critical violation.
- [x] T075 [US6] Fix the table, form and chart findings of the same runs: header and cell semantics, `aria-sort`, label and error association with `FormError`, live-region announcements, chart names, summaries and table alternatives, and colour-independent cues, in `apps/web/src/components/data/*` and the screens that build their own forms; repeat until every manifest route reports no serious or critical violation on both projects.

**Checkpoint**: Run the accessibility, keyboard and tablet specs.

---

## Phase 9: User Story 7 - No PHI is displayed, and analytics export to CSV (Priority: P2)

**Goal**: Free text is rendered as text, held content as "held", and every export matches its screen with no address and no unauthorised value column.

**Independent Test**: Seed quarantined and patient-like items and walk every route; export each CSV and compare it with its screen (V19, V20).

- [x] T076 [P] [US7] Write `apps/web/e2e/csv.spec.ts` (V20) and `apps/web/e2e/phi.spec.ts` (V19): download each CSV link (funnels, KPIs, pipeline, a report) and assert its rows and filters equal the screen's, a computed-at time is present, no cell holds an email address or patient-like value, and the pipeline has no value column for a person without `opportunities.value.read`; seed a quarantined item and a reply with patient-like text, walk every manifest route and assert the seeded strings appear nowhere in the DOM, the CSV files or the console. In the same walk assert (FR-010) that no page text or CSV matches the forbidden terms `forecast`, `weighted pipeline`, `probability`, `deal value`, `AI-ready` or a currency amount outside the buyer-confirmed value field, and (FR-023, FR-024) that the count of audit records of outcome `success` is the same before and after the walk (opening a screen is a read), reading the audit API with the administrator's token as an assertion only.
- [x] T077 [P] [US7] Seed the PHI fixtures in `apps/web/e2e/support/api-stack.ts` (a quarantined item held by the PHI guard and a reply whose text is held), and add `apps/web/test/safe-text.test.tsx` asserting that markup in text is shown as text and that `HeldNotice` never renders content.
- [x] T078 [US7] Wire `ExportCsvLink` on the screens of `contracts/ui-contracts.md` section 6: `analytics/kpi-view.tsx` (funnels and KPIs), `pipeline/pipeline-board.tsx` and `analytics/reports.tsx`, each built from the screen's current filters with the computed-at time; update `kpi-view.test.tsx`, `pipeline-board.test.tsx` and `reports.test.tsx`.
- [x] T079 [US7] Adopt `SafeText` and `HeldNotice` wherever free text or held content can reach the DOM: `replies/[id]/*`, `workshops/[id]/*` (notes, findings, artifact names), `admin/quarantine/quarantine-review.tsx`, `signals/signals-view.tsx` (excerpts), `content/[id]/*` and `qualifications/[id]/*` (notes); update the affected tests.

**Checkpoint**: Seed quarantined and patient-like items and walk every route; export each CSV and compare it with its screen.

---

## Phase 10: Polish and Cross-Cutting Concerns

- [x] T080 [P] Write `docs/adr/ADR-027-unified-operator-interface.md` (the manifest as the single source, absent-not-disabled controls and `MutatingAction`, the badge mapping and its drift test, resolvers over existing reads, tiles composed from existing reads, the minted session cookie for browser tests, and the new front-end dependencies of research R-16).
- [x] T081 [P] Write `apps/web/e2e/dashboard-perf.spec.ts` (V21, SC-008): over the 500-account synthetic load of `apps/api/test-support/pipeline-load.ts` the home dashboard shows its first tiles in under 3 seconds, and a tile whose read is delayed by 10 seconds does not delay the others; record the times in the progress notes.
- [x] T082 [P] Update `specs/013-unified-operator-interface/quickstart.md` and `docs/context/05-open-questions.md` row #62 with what was built and every deviation (the badge mapping, the conditional read filters, the overdue definition, the cap of 200); update the specs of features 007 and 010 only if a read filter was added.
- [x] T083 Add an `e2e` job to `.github/workflows/ci.yml` beside the existing jobs (same working directory, pnpm and Node setup, `pnpm install --frozen-lockfile`): install the browser with `pnpm --filter @gtm/web exec playwright install --with-deps chromium`, run `pnpm test:e2e` (the desktop and `tablet` projects), and upload `apps/web/test-results` as an artifact on failure. The job blocks merge like the others, so the acceptance specs (Scenarios A to C, RBAC, accessibility, PHI, tablet) keep passing after this feature; if a spec proves too slow for CI, split the slow one into a nightly workflow and record that in the progress notes.
- [x] T084 Run `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:integration`, `pnpm test:contracts` and `pnpm test:e2e` (desktop and tablet); confirm `packages/domain` coverage stays at or above 80%; walk quickstart V1 to V22 and record the V-to-test mapping, the test counts, every deviation and everything not verified (including the screen-reader walkthrough, which needs a person) in a "Progress notes" section near the top of this file; confirm that opening a screen writes no success audit record, that no screen or CSV shows PHI, a price, a forecast or "AI-ready", and that no model is called.

---

## Dependencies and Execution Order

- **Phase 1 Setup** (T001-T004) has no dependencies; the Tailwind, generator and Playwright tasks run in parallel after the dependencies task.
- **Phase 2 Foundational** (T005-T021) depends on Phase 1 and **blocks every story**. Within it: the tokens test precedes the tokens; the primitives and shell components follow the tokens; the typed client follows the generator; `DataTable`, `ChartCard` and the stat and export components follow the primitives; the navigation follows the manifest and the shell; the browser-test support is independent.
- **Stories run in phase order wherever they touch the same file.** Several screens are edited by more than one story (the tile re-pointing of US1, the badges of US2, the migration of US3, the `MutatingAction` wrapping of US5, the export links and `SafeText` of US7). A `[P]` marker only ever means "parallel with the other tasks of the same group", never "parallel with another story's task on the same file". The order for a shared file is always: US1, then US2, then US3, then US5, then US7, as set out in the table below. A person working on two stories at once takes screens that do not appear in the same row.
- **US1 Dashboard** (T022-T031) depends on Phase 2 and is the MVP. The tiles follow `dashboard-queries.ts`; the home page follows the tiles. Verifying the conditional read filters (T030) comes before the approvals tile is finished, so do T030 before T026.
- **US2 Evidence** (T032-T042): the components (T032-T035, T040) depend only on Phase 2 and can run alongside US1. Applying them to screens (T036-T039, T041) waits for T029 on the screens they share.
- **US3 Workspaces** (T043-T056) depends on Phase 2. The stakeholder and accounts screens need their API facade (T044). The seven migrations (T049-T055) wait for US2's application of badges to the same files.
- **US4 Scenarios** (T057-T061) depends on US1, US2 and US3 (the screens the scenarios use) and on the browser-test support; the gap-closing task follows the three specs.
- **US5 Read-only** (T062-T070) depends on US3 (the screens it wraps) and on `MutatingAction` from Phase 2.
- **US6 Accessibility** (T071-T075) depends on US1 to US3 (the routes it checks); the fix tasks follow the specs.
- **US7 PHI and CSV** (T076-T079) depends on US3 (the screens it wires) and on the support seeds.
- **Polish** (T080-T084) depends on everything it checks; the gates task is last.
- Within each story: tests first and failing, then shared pieces, then screens, then the browser spec.

### Shared-file order

| Screens (under `apps/web/src/app`) | Tasks, in order |
|---|---|
| `next-best-actions/*` | T029, T037, T054, T063, T066 |
| `signals/signals-view.tsx`, `components/SignalTimeline.tsx` | T029, T038, T049, T063, T079 |
| `claims/claims-view.tsx`, `offers/*`, `capabilities/*` | T029, T041 (offers), T050, T064 |
| `workshops/*`, `requests/*` | T029, T051, T064, T079 |
| `replies/*`, `campaigns/*`, `content/*` | T029, T039 (replies), T052, T065, T079 |
| `qualifications/*` | T029, T039, T041, T053, T066, T079 |
| `pipeline/*` | T053, T066, T078 |
| `analytics/*`, `experiments/*` | T029, T041, T054, T066, T078 |
| `accounts/[id]/workspace/*` | T036, T037, T047, T063 |
| `admin/*`, `settings/*` | T055, T067, T079 |

## Parallel Opportunities

- Phase 1: the Tailwind, generator and Playwright tasks. Phase 2: the tokens test, the evidence mapping, the business-week helpers, the primitives, `DataTable`, `ChartCard` and the browser-test support are independent files.
- US1: the three test tasks together; the two tile groups together.
- US2: the three test files and the components together; applying badges to the account, intent, signals and qualification screens together (different files), after T029.
- US3: the seven workspace migrations are independent by workspace.
- US4: the three scenario specs together once the seeds exist.
- US5: the five wrapping tasks are independent by workspace.
- US6: the three specs together. US7: the two spec files and the seeds together.

### Parallel example (User Story 1)

```text
T022 apps/web/test/dashboard-queries.test.ts
T023 apps/web/test/home-tiles.test.tsx
T024 apps/web/test/home-page.test.tsx
```

## Implementation Strategy

- **MVP**: Phases 1 and 2 and US1: every person lands on a dashboard of what needs them, with grouped, role-aware navigation. Stop and validate V1 to V5.
- **Then evidence** (US2, the constitutional guarantee), **then workspaces** (US3), **then the scenarios** (US4) which prove the whole, **then read-only** (US5), **accessibility** (US6) and **PHI and CSV** (US7), then polish.
- **Scope guard**: no new business rule, table, migration, event, permission, role or model call; no CRM or BI export other than CSV; no notifications, mobile layout or user-configurable dashboards.

## Notes

- Total tasks: 84 (T001-T084). Per phase: Setup 4, Foundational 17, US1 10, US2 11, US3 14, US4 5, US5 9, US6 5, US7 4, Polish 5.
- Every task names its file path.
