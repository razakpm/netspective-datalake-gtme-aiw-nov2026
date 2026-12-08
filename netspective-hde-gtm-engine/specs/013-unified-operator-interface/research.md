# Research: Unified Operator Interface and Reporting

**Feature**: 013-unified-operator-interface | **Date**: 2026-12-07

Feature 013 changes the web app (`apps/web`) and adds tests. It adds no table, no migration and no business rule. The request fixes the tooling (Next.js App Router, shadcn/ui and Tailwind, a typed client generated from OpenAPI, TanStack Table, Recharts, a shared evidence badge, server-side RBAC plus API enforcement, Playwright for Scenarios A to C and RBAC). The decisions below say how each fits what exists. Every threshold and label not stated in the sources is a labelled hypothesis (open question #62).

## R-01 Approach: unify in place, workspace by workspace

**Decision**: Do not rewrite the 33 existing screens. Add a small shared layer, then migrate each workspace onto it in slices:

1. **Shared layer**: Tailwind and the `components/ui` primitives, `PageShell`, `DataTable`, `EvidenceBadge`, `EvidenceDrawer`, `StatTile`, `ChartCard`, `EmptyState`, `ErrorState`, a skip link, and the workspace manifest.
2. **Missing pieces**: the home dashboard (there is no `/` page today), an accounts list, the Stakeholder workspace, and an account page that links to the other workspaces.
3. **Per workspace**: apply the shared layer to its existing screens (badges, drill-down, structure, keyboard and tablet fixes), keeping each screen's current behaviour and tests green.

**Rationale**: Small vertical slices with tests kept green (CLAUDE.md). The 56 existing web tests and the five Playwright specs keep protecting what already works.

**Inventory (what exists today)**:

| Workspace | Existing screens | Gap |
|---|---|---|
| Target Account | `accounts/[id]/workspace` (signals, hypotheses, engagement, recommendation, intent panels) | no accounts list; no links to stakeholders, workshops, qualification, opportunity, campaigns |
| Signal Feed | `signals` | badges and drill-down |
| Offer | `offers`, `capabilities`, `claims` | badges, structure |
| Workshop | `workshops`, `workshops/[id]`, `requests` | structure |
| Stakeholder | none (roles are inside other screens) | **new workspace** |
| Content & Campaign | `content`, `campaigns`, `campaigns/approvals`, `replies` | structure |
| Qualification / Opportunity | `qualifications`, `pipeline` | structure, badges |
| Analytics | `analytics`, `experiments` | charts, tables, CSV on every list |
| Home | none | **new dashboard** |

**Alternatives considered**: A rewrite on the new component library. Rejected: it would break 56 tests and five browser specs for no user-visible gain.

## R-02 Styling and components: Tailwind v4 with shadcn/ui-style primitives

**Decision**: Add Tailwind CSS 4 (PostCSS plugin) to `apps/web`. Use the shadcn/ui approach: component source is copied into `apps/web/src/components/ui/` (not a package), built on Radix primitives, `class-variance-authority`, `clsx` and `tailwind-merge`. Colour, spacing and focus come from CSS variable tokens in one stylesheet. Icons from `lucide-react`.

- **Primitives copied**: button, badge, card, dialog (the drill-down), table, tabs, select, input, label, skeleton, alert, tooltip. Nothing else until needed.
- **Tokens**: chosen so every text and control colour pair is at least 4.5:1 (3:1 for large text and component edges), verified by a unit test that computes the ratios from the token values. Status never relies on colour alone.
- **Focus**: one visible focus ring token (at least 3:1, not clipped), used by every primitive (WCAG 2.2 2.4.11, 2.4.13).
- **Target size**: interactive controls at least 24 by 24 CSS pixels, 44 by 44 for primary actions on tablet (WCAG 2.2 2.5.8).
- **No dark mode** in this feature.

**Rationale**: Requested; copied primitives mean no runtime component dependency to audit, and Radix gives tested focus trapping, roving focus and ARIA.

**Alternatives considered**: Keep unstyled HTML. Rejected: contrast, focus and tablet reflow need shared tokens. A packaged component library. Rejected: shadcn's copy model is what the request names.

## R-03 Typed API client generated from the OpenAPI contracts

**Decision**: Generate TypeScript types from the contracts in `specs/*/contracts/*.openapi.yaml` with `openapi-typescript`, and call the API through `openapi-fetch` on top of the existing same-origin proxy (`/api/v1/*`, which attaches the session's ID token on the server).

- **Where**: `apps/web/src/lib/api/generated/<feature>-<name>.d.ts` (one file per contract, named by feature number so the two `engagement.openapi.yaml` files do not collide), plus `apps/web/src/lib/api/client.ts` (one client, the idempotency key on every change, the existing `CatalogueApiError` mapping).
- **Generated files are committed**, and a test regenerates them in memory and fails if they differ from the committed ones, so a contract change cannot go unnoticed.
- **Migration**: new code (dashboard, stakeholder, drill-down) uses the typed client directly. Existing `lib/*-api.ts` modules keep their exported interface (screens and fakes depend on it) and are re-implemented on the typed client one workspace at a time, with a compile-time assertion that each facade's response type is the generated one.
- **Known limit**: a contract can be wrong (feature 012 found two). The server-side contract tests keep validating real responses against the same files; generation does not replace them.

**Rationale**: Requested; removes hand-copied response types, which are the main source of drift between screens and API.

**Alternatives considered**: Generate a full runtime SDK (orval, openapi-generator). Rejected: heavier and duplicates the proxy and error handling already in place.

## R-04 One workspace manifest drives navigation, the dashboard, guards and tests

**Decision**: One typed manifest, `apps/web/src/lib/workspaces.ts`, lists each workspace, its routes, the read right each needs, the rights that unlock its edit controls, and whether a dashboard tile exists. It feeds:

- the navigation (grouped by workspace, an item only when the person holds the read right, and no empty group);
- the home dashboard (a tile only when the person holds the right to read what it summarises);
- the server-side page guards (`requirePermission` in each `page.tsx`);
- the tests: a static scan asserts every `page.tsx` under `apps/web/src/app` appears in the manifest (or in an explicit public or admin exemption), so a screen cannot be added unguarded, and the Playwright RBAC test walks the manifest.

**Rationale**: Today navigation, guards and tests each repeat the permission strings (`nav.tsx` and each `page.tsx`). One source removes drift and makes "role-aware navigation" and "no link to a page the person cannot open" checkable.

**Alternatives considered**: Leave the per-page checks. Rejected: nothing proves the navigation and the guards agree.

## R-05 Server-side RBAC plus API enforcement

**Decision**: Two layers, as today, made uniform:

1. **Server components** read the principal (`/auth/me`) once per request, check the manifest's read right (`requirePermission`), and render a "Forbidden" page without fetching data for a person who lacks it. The dashboard decides which tiles to render on the server.
2. **The API** still enforces every right on every call and audits refusals. A hidden control is a convenience.

**Edit controls are absent, not disabled**, for a person without the right. A shared `<Can permission>` wrapper renders children only when the right is held. Every control that triggers a change is rendered through one `MutatingAction` wrapper (button, form or link) that sets `data-mutates="true"`. The executive test asserts zero `[data-mutates]` on every screen, and a static scan fails a screen that calls a non-GET client method outside such a wrapper.

**Rationale**: Gives FR-014 and FR-017 a mechanical check instead of a manual one.

**Alternatives considered**: Disabled buttons. Rejected: the spec requires absence, and a disabled control still leaks that an action exists.

## R-06 The evidence badge: one component, one mapping, a drift test

**Decision**: `EvidenceBadge` takes a stored status string and renders exactly one of the labels. The mapping is a pure table in `apps/web/src/lib/evidence-status.ts`:

| Stored status | Label |
|---|---|
| `buyer_confirmed` | Buyer-confirmed |
| `observed` | Observed |
| `ai_hypothesis` | AI hypothesis |
| `derived_interpretation` | Unconfirmed: derived interpretation |
| `unverified_assumption` | Unconfirmed: unverified assumption |
| `contradictory` | Unconfirmed: contradicted |
| `unknown`, or none stored | Unconfirmed: no status stored |

Hypothesis, qualification-fact and reply-extract statuses are mapped through the same table (a fact `confirmed` by a person on buyer-side evidence is `buyer_confirmed`; the mapping for each owning status vocabulary is listed in `contracts/ui-contracts.md`).

- The badge is text plus an icon and a pattern, never colour alone.
- **Weakest wins** (FR-008): when a value rests on several statuses, `weakestStatus` picks the lowest in the order buyer-confirmed, observed, AI hypothesis, unconfirmed.
- **Drift test**: a unit test imports the status vocabularies from `@gtm/domain` and `@gtm/ai-contracts` and fails if any stored value has no mapping, so a new status cannot reach a screen unlabelled.

**Rationale**: The labels are a constitutional rule (I, II, XVIII), so the mapping is data with a test, not logic spread across screens. "AI hypothesis" is kept for the stored `ai_hypothesis` status alone, because a derived interpretation can be an analyst's and an unverified assumption a person's, and labelling them "AI" would misstate provenance (I, III). Everything not confirmed and not AI-inferred shows "Unconfirmed" with its exact stored status beside it, so nothing shows stronger or differently than it is stored. The fourth label and the order of strength are labelled hypotheses to confirm (#62).

**Alternatives considered**: Compute the label per screen. Rejected: it is how labels drift.

## R-07 Evidence drill-down: resolvers over existing endpoints

**Decision**: `EvidenceDrawer` (a Radix dialog: focus trapped, Escape closes, focus returns to the trigger) takes a list of references (`{kind, id}`), as the owning features already return them, and resolves each through a table of resolvers in `apps/web/src/lib/evidence-resolvers.ts`. Each resolver calls an existing read and returns one normalised record: kind, a short title, status, source, date, and a link to the full screen.

| Reference kind | Existing read |
|---|---|
| `signal` | `GET /signals/{id}` |
| `hypothesis` | `GET /hypotheses/{id}` |
| `icp_assessment` | `GET /icp-fit-assessments?accountId=` |
| `qualification_fact`, `evaluation` | `GET /qualifications/{id}` |
| `engagement_event` | `GET /accounts/{id}/engagement` |
| `buyer_statement`, `reply_extract` | `GET /replies/{id}` |
| `workshop` | `GET /workshops/{id}` |
| `claim` | `GET /claims/{id}` |

A reference that does not resolve, or whose record was purged, shows "no longer available" and the value keeps its badge. Contradicting evidence is shown in its own group. Kinds the owning features return but no endpoint can resolve are listed in `contracts/ui-contracts.md`; if there are any, one small read-only resolver is added to the owning module, not a new generic API.

**Rationale**: No new endpoint, no cross-module read, and the drill-down never shows more than the person's rights already allow.

**Alternatives considered**: One generic `/evidence/{kind}/{id}` API. Rejected: it would need a cross-module read and its own authorisation for every kind.

## R-08 The home dashboard: per-tile reads, independent, with parity by construction

**Decision**: No new API. The home page is a server component that decides which tiles to render from the manifest and the person's rights, then each tile is a client component with its own data hook, its own loading state and its own error state, so one slow or failing source never delays the rest (FR-004).

| Tile | Right to read | Existing read | Destination |
|---|---|---|---|
| Next best actions | `intent.read` | `GET /next-best-actions?state=open&sort=urgency` | `/next-best-actions` |
| Campaign approvals | `campaigns.read` | `GET /campaigns?state=awaiting_approval` | `/campaigns/approvals` |
| Claim approvals | `claims.read` | `GET /claims?status=in_review` | `/claims` |
| Reply approvals | `replies.read` | `GET /replies` (drafts awaiting approval) | `/replies` |
| Signals to review | `signals.read` | `GET /signals?reviewStatus=pending` | `/signals` |
| Workshops this week | `workshops.read` | `GET /workshops?state=booked`, filtered to the business week | `/workshops` |
| Capacity | `offers.read` | `GET /offers`, then `GET /offers/{id}/capacity/status` | `/offers` |
| Overdue follow-ups | `qualification.read`, `intent.read` | `GET /scoping-calls/due`; next best actions past their review date | `/qualifications`, `/next-best-actions` |
| Experiment status | `experiments.read` | `GET /experiments` and its detail | `/experiments` |

- **Parity (FR-004, SC-004)**: each tile's query lives in `apps/web/src/lib/dashboard-queries.ts` and is imported by both the tile and the destination screen with the same filter, so the two counts come from the same call. A test renders both over the same fake data and compares.
- **Counts and caps**: lists return pages (`cursor`, `limit`). A tile reads up to 200 items and shows "200+" beyond that; its destination screen pages.
- **Business week**: "this week" and "overdue" use the business time zone and Monday-to-Friday days, through small pure helpers in `apps/web/src/lib/business-week.ts`. The web app imports no workspace package today and keeps it that way (no `transpilePackages`); a test compares the helpers with `localDateOf` and `businessDaysBetween` from `@gtm/domain`, which the web package takes as a dev dependency for tests only.
- **Gaps to confirm at implementation**: whether the reply summary exposes its draft state (if not, add one read-only filter value `awaiting_approval` to `GET /replies`, an additive change to feature 010); the claims status vocabulary for "waiting" (`in_review`, and `needs_review` as the contract names it). Both are listed in `contracts/ui-contracts.md`.
- **Overdue follow-ups** are the Offer 6 scoping calls past five business days and open next best actions past their review date. Deferrals past a revisit date are out of this tile (the opportunity list does not expose them); a labelled hypothesis (#62).

**Rationale**: Reuses the owning features' reads and rights, adds no rule, and meets "independent tiles" without a server aggregate that would need every right at once.

**Alternatives considered**: A `/dashboard` aggregate endpoint. Rejected: it would join five modules and need its own per-tile authorisation, and one failing source would fail the response.

## R-09 Lists with TanStack Table

**Decision**: One `DataTable` wrapper over `@tanstack/react-table`, used for every list that needs sorting, filtering or paging.

- **Semantics**: a real `<table>` with a caption, `<th scope>`, and sortable headers as buttons with `aria-sort`. Row actions are real links or buttons in the row, reachable by keyboard.
- **Server or client**: where the API supports `cursor`, `limit` or filters the table drives them; otherwise it sorts and filters the fetched page in the browser.
- **Reflow at 768 pixels**: the table scrolls inside its own labelled region when wide, never the page, and keeps its first column and row actions reachable.
- **Version**: the registry's current major is 9; its API is verified in the first task and the wrapper hides it from screens, so a fall-back to 8 would touch one file.

**Rationale**: Requested; a headless table keeps the markup accessible and the styling ours.

**Alternatives considered**: Hand-built tables per screen (today). Rejected: sorting, paging and a11y would be repeated per screen.

## R-10 Charts with Recharts, always with a table alternative

**Decision**: `ChartCard` wraps a Recharts bar chart (the funnels, the pipeline by stage, capacity per offer). Every chart:

- has an accessible name and a one-sentence text summary;
- has the same data as a visible, keyboard-reachable data table behind a "Show as table" control;
- uses the stored `no data` and `not applicable` states, never a zero;
- shows the target as a labelled reference line (hypothesis, measured or replaced), never an unlabelled one;
- encodes series by pattern and label as well as colour, with the contrast tokens of R-02.

Recharts renders SVG; its tooltips are not reachable by keyboard, so the table alternative carries the exact values.

**Alternatives considered**: Charts only (inaccessible values). Rejected by WCAG 1.1.1 and 1.4.1.

## R-11 Workspaces to finish: accounts list, the account page, and Stakeholder

**Decision**:

- **Accounts list** (`/accounts`): a `DataTable` over `GET /accounts` (filters `orgType`, `fit`, `eligible`, `q`), the entry to the Target Account workspace.
- **Target Account page**: keep the existing panels; add a sticky in-page nav and a "Related" block with one link to each of the account's stakeholders, workshops, qualification, opportunity and campaigns, so each is one selection away (SC-009). Give every hypothesis, ICP fit, signal and intent dimension its badge and drill-down.
- **Stakeholder workspace** (`/accounts/[id]/stakeholders` and `/stakeholders`): the people at an account from `GET /contacts?accountId=`, each with its stakeholder roles, authority status and evidence, the badge and drill-down, and confirm and edit controls only with `stakeholders.edit`, `evidence.record` or `contacts.edit` as the contacts contract already defines. No new right.

**Rationale**: These are the gaps the inventory shows; everything else is applying the shared layer.

## R-12 Accessibility, keyboard and tablet

**Decision**:

- **Automated**: `@axe-core/playwright` runs on every route in the manifest with the tags `wcag2a`, `wcag2aa`, `wcag21aa` and `wcag22aa`, for the operator, the executive and an approver, and fails on any `serious` or `critical` violation. Unit tests cover the pieces axe cannot see: the contrast-ratio test of the tokens, focus return from the drawer, `aria-sort`, and the error-announcement helper.
- **Keyboard**: a skip link to the main region, a logical focus order, no trap other than the modal drawer (which returns focus), visible focus, and every control reachable. A Playwright test completes the main journeys with the keyboard alone.
- **Forms**: every field has a label; errors are tied to the field with `aria-describedby` and announced in a live region; a shared `FormError` is used by every form.
- **Tablet**: a Playwright project at 768 by 1024 runs the route walk and asserts `document.documentElement.scrollWidth <= innerWidth` and that every manifest control is reachable.
- **Not covered by automation** (recorded in the progress notes): a screen-reader walkthrough, which needs a person.

**Alternatives considered**: Manual audit only. Rejected: not repeatable. A unit-level axe in jsdom. Rejected: jsdom has no layout, so contrast and reflow need a real browser.

## R-13 No PHI displayed

**Decision**: The interface renders only what the API returns, and the API returns only text that passed the PHI boundary, so the UI adds three guarantees and a test:

- held and quarantined items render as "held" with no content (existing `quarantine` screens show metadata only; the shared `HeldNotice` is used wherever content could appear);
- the shared `SafeText` component renders text as text (never as HTML) and is the only way free text reaches the DOM;
- a Playwright test seeds a quarantined item and a reply with patient-like text, walks every route and asserts the seeded strings appear nowhere in the DOM, in a CSV, or in a console message.

**Rationale**: Constitution IV; defence in depth behind the server.

## R-14 CSV export

**Decision**: Reuse the API's `format=csv` on funnels, KPIs, qualification analytics, reports and the pipeline list (feature 012). A shared `ExportCsvLink` builds the URL from the screen's current filters (the helpers `csvUrl` and `reportCsvUrl` exist), shows the computed-at time, and is a plain link so it works with the keyboard. A test compares the CSV rows with the screen's figures and asserts no cell holds an address.

## R-15 Playwright end-to-end

**Decision**:

- **Authentication**: the web app reads the Auth.js session cookie (an encrypted JWT holding `idToken`). The e2e support mints that cookie with `next-auth/jwt` `encode` and the test `AUTH_SECRET`, using the ID tokens the in-memory API stack issues for synthetic users (operator, Sales and service lead, campaign approver, read-only executive). No test-only sign-in is added to the app. Signing in through a real identity provider stays outside these tests.
- **Stack**: the existing `e2e/support/api-stack.ts` (in-memory API with fake providers) is extended to seed the synthetic organisations of the acceptance document and to expose the users' tokens.
- **Specs**: `scenario-a.spec.ts`, `scenario-b.spec.ts`, `scenario-c.spec.ts` (replacing the API-step in the existing Scenario C spec with operator steps in the browser), `rbac.spec.ts` (executive, operator, approver walk of the manifest; no `[data-mutates]` for the executive; a direct write is refused and audited), `a11y.spec.ts` (axe on every route) and `phi.spec.ts`. A second project runs the a11y and reflow specs at tablet width.
- **No direct API call performs a scenario step**: the specs use only `page` interactions. Reads for assertions (audit, analytics) may use the API with a token, and are marked as assertions.
- **Not part of the default gate** (needs a browser, as today); `pnpm test:e2e` runs it, and `pnpm --filter @gtm/web exec playwright install chromium` installs it.

**Rationale**: Meets "run end to end through the UI" without weakening authentication.

## R-16 Dependencies

| Package | Version at planning | Use | Where |
|---|---|---|---|
| `tailwindcss`, `@tailwindcss/postcss` | 4.3.5 | styling | web |
| `class-variance-authority`, `clsx`, `tailwind-merge` | 0.7.1, 2.1.1, 3.7.3 | component variants | web |
| `@radix-ui/react-*` (dialog, tabs, select, tooltip, slot, label) | 1.x | accessible primitives | web |
| `lucide-react` | 1.88.0 | icons | web |
| `@tanstack/react-table` | 9.3.1 | lists | web |
| `recharts` | 3.11.3 | charts | web |
| `openapi-typescript` (dev), `openapi-fetch` | 7.13.0, 0.17.0 | typed client | web |
| `@axe-core/playwright` (dev) | 4.14.1 | accessibility checks | web |

Exact versions are pinned when installed; each is at least two weeks old.
