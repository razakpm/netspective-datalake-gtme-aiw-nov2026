# Implementation Plan: Unified Operator Interface and Reporting

**Branch**: `013-unified-operator-interface` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/013-unified-operator-interface/spec.md`

## Summary

One coherent internal UI over the screens of features 002 to 012, focused on decisions and evidence, plus dashboards. The feature changes `apps/web` and adds tests; it adds no table, migration, event, permission, role or business rule.

- **Shared layer.** Tailwind with shadcn/ui-style primitives, a `PageShell`, a `DataTable` (TanStack Table), `ChartCard` (Recharts, always with a table alternative), one `EvidenceBadge` and `EvidenceDrawer`, and consistent empty, loading and error states.
- **Single source for navigation, dashboard, guards and tests.** A typed workspace manifest.
- **New screens.** A home dashboard with independent tiles, an accounts list, and the Stakeholder workspace; the account page links to every other workspace.
- **Labels and evidence.** Every AI-derived or evidence-dependent value carries one of AI hypothesis (only a value an assistant inferred), Buyer-confirmed, Observed or Unconfirmed (with its exact stored status beside it), taken from its stored status, with a drill-down to the records behind it. Hypotheses and source targets are labelled.
- **Quality.** WCAG 2.2 AA, keyboard use and 768-pixel tablet reflow, checked automatically; no PHI displayed; CSV export on analytics.
- **Typed client.** Types generated from the OpenAPI contracts, with a freshness test.
- **Proof.** Playwright runs Scenarios A, B and C, RBAC (including the read-only executive), accessibility, PHI and tablet width through the UI.

**Technical approach** (details in [research.md](research.md)): unify in place, workspace by workspace, keeping the 56 existing web tests and five browser specs green.

**Important decisions and departures**

1. **No new API.** The dashboard composes the owning features' existing reads, one tile per read, each loading and failing alone. Two additive read-only changes may be needed (a reply filter value, a workshop date filter); both are conditional and listed in [contracts/ui-contracts.md](contracts/ui-contracts.md) (R-08).
2. **A workspace manifest** drives navigation, tiles, page guards and tests, with a static check that every page is in it (R-04).
3. **Edit controls are absent, not disabled**, and every state-changing control is a `MutatingAction` (`data-mutates`), so the executive test is mechanical (R-05).
4. **The badge mapping is data with a drift test** against the status vocabularies of `@gtm/domain` and `@gtm/ai-contracts` (R-06). The web app keeps importing no workspace package at runtime (R-08).
5. **Evidence drill-down uses resolvers over existing reads**, not a new generic endpoint (R-07).
6. **Browser tests mint the Auth.js session cookie** from tokens the in-memory API issues; no test-only sign-in is added to the app (R-15).
7. **New front-end dependencies** (Tailwind, Radix primitives, TanStack Table, Recharts, openapi-typescript and openapi-fetch, axe) are justified in Complexity Tracking (R-16).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Next.js 16 (App Router) and React 19 (existing); new: Tailwind CSS 4, Radix primitives with `class-variance-authority`, `clsx`, `tailwind-merge` and `lucide-react` (shadcn/ui approach), `@tanstack/react-table`, `recharts`, `openapi-typescript` and `openapi-fetch`, `@axe-core/playwright` (dev). Versions in research R-16.

**Storage**: N/A. The web app has no database. No migration; `COLUMN_CLASSIFICATION` unchanged.

**Testing**: Vitest in the root `unit` project for the web unit tests (React Testing Library and user-event under jsdom, as today): the badge mapping and its drift test, the manifest, the contrast tokens, the business-week helpers, tile parity, tables, charts and the generated-types freshness check. Playwright (`apps/web/e2e`) for Scenarios A to C, RBAC, accessibility (axe), PHI and tablet width. The existing API contract tests stay as they are.

**Target Platform**: modern evergreen desktop browsers and a tablet at 768 pixels; the Node.js server that already serves `apps/web`.

**Project Type**: web application (the internal operator UI over the existing API).

**Performance Goals**: the home dashboard shows its first tiles in under 3 seconds over the 500-account synthetic set (SC-008); a slow tile never delays the others.

**Constraints**:

- WCAG 2.2 AA on every route; keyboard-only operation; no horizontal scroll at 768 pixels.
- No PHI in the DOM, in a CSV or in the console.
- No price, forecast, weighted pipeline, probability or "AI-ready" shown.
- Opening a screen is a read: no model call, no message, no state change.
- Edit controls are absent without the right; the API still enforces every right and audits refusals.

**Scale/Scope**: about 33 existing screens migrated onto the shared layer across eight workspaces, three new screens (home, accounts list, stakeholders), six shared components, and six Playwright specs.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | How the plan meets it |
|---|---|---|
| I Evidence before inference | Pass | Every value carries its stored evidence status, with a drill-down to the records; nothing is upgraded by the UI (R-06, R-07). |
| II Buyer-confirmed facts are distinct from assumptions | Pass | Separate labels that never overlap; "AI hypothesis" only for an assistant's inference; everything else not confirmed is "Unconfirmed" with its exact stored status, so a person's assumption is never called AI; the weakest status wins (R-06). |
| III Provenance for everything | Pass | The drill-down shows kind, status, source and date for each record. |
| IV Non-PHI by default | Pass | The UI renders only what the API returns after the PHI boundary; held items show "held"; free text is rendered as text; a browser test seeds quarantined and patient-like text and finds none (R-13). |
| V No unsupported claims | Pass | The UI shows no claim text of its own; claim status and approvals come from feature 005's records. |
| VI ICP focus | Pass | Unchanged; the UI shows fit and exclusion as the API states them. |
| VII Buyer value before automation volume | Pass | The dashboard surfaces decisions and evidence, not volume. |
| VIII Human approval for external commitments | Pass | The UI adds no send, approval or decision path. Approvals still go through the owning features; an approval control is absent without the right (R-05). |
| IX Deterministic rules for policy decisions | Pass | No rule is added. Badge mapping, business week and tile filters are pure, tested code. |
| X Structured AI outputs | N/A | No model is called. |
| XI Untrusted input | Pass | Text from outside is rendered as text, never as HTML (`SafeText`). |
| XII Explainable recommendations | Pass | The next best action tile and queue link to the action's reason, evidence and what would change it (feature 011). |
| XIII Delivery capacity is a first-class constraint | Pass | A capacity tile per offer, and "limit not set" when none is. |
| XIV Privacy and data minimisation | Pass | Lists show only the fields the API returned; exports drop addresses and the value column without the right. |
| XV Provider independence | N/A | No provider is touched. |
| XVI Modular monolith first | Pass | No new deployable. The web app adds no cross-module read: it calls the same API. It imports no workspace package at runtime. |
| XVII Test before autonomous action | Pass | Tests first for the pure pieces; no autonomous action is added. |
| XVIII Hypotheses are labelled | Pass | Targets, thresholds, KPI definitions and rule values are shown with their status and review time (R-10, FR-009). |

**Gate result**: all principles pass or are not applicable. The new dependencies are tracked below. **Post-design re-check**: the design (research, data model, UI contracts) introduces no storage, no endpoint, no new right and no runtime import of server code; the result stands.

## Project Structure

### Documentation (this feature)

```text
specs/013-unified-operator-interface/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui-contracts.md
├── checklists/
│   └── requirements.md
└── tasks.md             # created by /speckit-tasks
```

### Source Code (repository root)

```text
apps/web/
├── package.json                       # new dependencies; scripts: generate:api
├── postcss.config.mjs                 # Tailwind v4
├── playwright.config.ts               # desktop and tablet projects
├── src/
│   ├── app/
│   │   ├── globals.css                # Tailwind and the design tokens
│   │   ├── layout.tsx                 # skip link, grouped navigation, main landmark
│   │   ├── page.tsx                   # NEW home dashboard (server: tiles by right)
│   │   ├── home/                      # NEW tiles (client, one hook each)
│   │   ├── accounts/page.tsx          # NEW accounts list
│   │   ├── accounts/[id]/workspace/   # + related links, badges, drill-down
│   │   ├── accounts/[id]/stakeholders/ # NEW
│   │   ├── stakeholders/page.tsx      # NEW cross-account list
│   │   └── ...                        # existing screens migrated onto the shared layer
│   ├── components/
│   │   ├── ui/                        # NEW copied primitives (button, badge, card, dialog, table, tabs, select, ...)
│   │   ├── shell/                     # NEW PageShell, Nav (grouped), SkipLink, Can, MutatingAction, HeldNotice, SafeText
│   │   ├── evidence/                  # NEW EvidenceBadge, EvidenceDrawer
│   │   ├── data/                      # NEW DataTable, ChartCard, StatTile, ExportCsvLink, EmptyState, ErrorState
│   │   └── nav.tsx                    # replaced by the manifest-driven navigation
│   └── lib/
│       ├── workspaces.ts              # NEW manifest
│       ├── evidence-status.ts         # NEW badge mapping, weakestStatus
│       ├── evidence-resolvers.ts      # NEW
│       ├── dashboard-queries.ts       # NEW tile queries shared with destinations
│       ├── business-week.ts           # NEW pure helpers
│       ├── authz.ts                   # NEW requirePermission for server components
│       └── api/                       # NEW typed client: client.ts, generated/*.d.ts
├── test/                              # NEW unit tests (mapping, manifest, tokens, tiles, tables, charts, generated freshness)
└── e2e/
    ├── support/                       # api-stack.ts extended; session-cookie minting; accessibility helper
    ├── scenario-a.spec.ts             # NEW
    ├── scenario-b.spec.ts             # NEW
    ├── scenario-c.spec.ts             # extended to operator steps in the UI
    ├── rbac.spec.ts                   # NEW (operator, approver, executive)
    ├── a11y.spec.ts                   # NEW (axe, desktop and tablet)
    └── phi.spec.ts                    # NEW
docs/adr/ADR-027-unified-operator-interface.md   # NEW
```

**Structure Decision**: all code changes are in `apps/web`, with the API untouched except for the two conditional, additive read filters of R-08. The shared components live under `components/{ui,shell,evidence,data}` so screens import one place; screens keep their route files and their `lib/*-api.ts` facades while the typed client replaces their internals workspace by workspace.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Tailwind 4, Radix primitives, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react` | Shared tokens for contrast, focus and tablet reflow; accessible dialog, tabs and select | Hand-written CSS and dialogs per screen would repeat the work and the accessibility bugs 33 times |
| `@tanstack/react-table` | One accessible, sortable, filterable, paged table for every list | Per-screen tables (today) repeat sorting and a11y |
| `recharts` | Funnels, pipeline and capacity charts, each with a table alternative | Hand-built SVG charts would cost more and be less tested |
| `openapi-typescript`, `openapi-fetch` | Typed client from the contracts; removes hand-copied response types | Hand-copied types drift (feature 012's contract had two errors) |
| `@axe-core/playwright` (dev) | Repeatable WCAG 2.2 AA checks on every route | A manual audit is not repeatable |
| Workspace manifest and `MutatingAction` convention | Makes role-aware navigation and "no edit controls" mechanically testable | Per-page permission strings and manual review cannot prove the navigation and the guards agree |
| `@gtm/domain` as a web dev dependency (tests only) | Drift tests against the status vocabularies and business-day helpers | Copying the vocabularies into the web tests would drift |
