# Data Model: Unified Operator Interface and Reporting

**Feature**: 013-unified-operator-interface | **Date**: 2026-12-07

This feature stores nothing. It adds no table, column, migration, event, permission or role. Everything below is a view model in `apps/web`: the shapes the shared layer passes around, each derived from what the API already returns. The `COLUMN_CLASSIFICATION` registry and the audit log are unchanged. Opening a screen is a read.

## Workspace manifest (`apps/web/src/lib/workspaces.ts`)

One typed list, the single source for navigation, the dashboard, page guards and tests.

| Field | Meaning |
|---|---|
| `key` | one of `target_account`, `signal_feed`, `offer`, `workshop`, `stakeholder`, `content_campaign`, `qualification_opportunity`, `analytics`, plus `administration` |
| `label` | the navigation group name |
| `routes[]` | each route: `path` (a Next route pattern), `label`, `read` (the permission needed to open it), `edit` (permissions that unlock its controls, for the tests), `inNav` (shown as a link) |
| `tile?` | the dashboard tile this workspace owns, if any (see below) |

Rules:

- A route appears in the navigation only when the person holds its `read` right. A group with no visible route is not rendered.
- Every `page.tsx` under `apps/web/src/app` is in the manifest or in an explicit exemption list (public pages, the no-access page, the sign-in handler). A test fails otherwise.
- The manifest never contains a permission that is not in `PERMISSIONS`; a test checks it against `@gtm/domain`.

## Dashboard tile

| Field | Meaning |
|---|---|
| `key` | `nba`, `approvals_campaigns`, `approvals_claims`, `approvals_replies`, `approvals_signals`, `workshops_week`, `capacity`, `overdue`, `experiment` |
| `read` | the right needed to show it (the same as its destination's) |
| `query` | the function in `dashboard-queries.ts` that fetches it; the destination screen imports the same function |
| `href` | the destination route (always a route the person may open) |
| result | `{ state: "loading" }`, `{ state: "ready", count, items[], capped }` or `{ state: "error" }`; `capped` is true at 200 items |

A tile has no stored state. Each tile loads and fails alone.

## Evidence badge model

| Field | Meaning |
|---|---|
| `status` | the stored status string, as returned by the API (or none) |
| `label` | exactly one of `AI hypothesis`, `Buyer-confirmed`, `Observed`, `Unconfirmed` |
| `qualifier?` | for `Unconfirmed`, the exact stored status: `derived interpretation`, `unverified assumption`, `contradicted` or `no status stored` |
| `strength` | 3 buyer-confirmed, 2 observed, 1 AI hypothesis, 0 unconfirmed, used only to pick the weakest |

Mapping (a pure table, also in `contracts/ui-contracts.md`): `buyer_confirmed` to Buyer-confirmed; `observed` to Observed; `ai_hypothesis` to AI hypothesis; `derived_interpretation`, `unverified_assumption`, `contradictory`, `unknown` and none to Unconfirmed (with the exact stored status as the qualifier). The mapping is never computed from content, only from the stored status.

## Evidence record (the drill-down)

| Field | Meaning |
|---|---|
| `ref` | `{ kind, id }` as the owning feature returned it |
| `state` | `resolved` or `unavailable` |
| `title` | a short, PHI-checked label from the owning record (never free text the API did not return) |
| `status` | the stored status, shown with its badge |
| `source`, `date` | where it came from and when |
| `role` | `supporting` or `contradicting` |
| `href?` | the screen that shows the record in full, only if the person may open it |

Resolution is by the table of resolvers in `contracts/ui-contracts.md`, each over an existing read.

## Table column definition

A column has an `id`, a header label, an accessor over the API's item, whether it sorts (and whether the API or the browser sorts), a cell renderer, and optionally a badge accessor. A list's columns never include a field the API did not return, so no hidden value reaches the DOM.

## Chart series

A series has a label, points (`{ x, y | null, display }` where `display` is `value`, `no_data` or `not_applicable`), an optional target (`value`, `status`, `reviewedAt`, `source`), and the text summary and the table rows shown as the alternative.

## Mutating control

Every control that causes a non-GET call is rendered by `MutatingAction`, which sets `data-mutates="true"` and renders only when the person holds the right it declares. It is what the executive test and the static scan look for.

## Relationships and state

- A tile reads through the typed client with the person's session; it never reads another module's table (there is no database access in the web app).
- Badge, drill-down and tile counts are all derived at render time from API responses. Nothing is cached beyond the page's own state, so a status changed elsewhere is shown on the next load.
- There are no state transitions of our own.
