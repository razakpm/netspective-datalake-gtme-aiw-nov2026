# ADR-027: One operator interface from a workspace manifest, absent-not-disabled controls, and badges from stored status only

**Status**: Proposed (feature 013)  **Date**: 2026-12-08

## Context

Feature 013 joins the screens of features 002 to 012 into one interface for people who decide with evidence in front of them. The risks are the constitution's: an AI-derived value that looks confirmed (I, II, V), a control shown to someone who may not use it (VIII), PHI or a forbidden figure reaching a screen (III, XVIII), and a second copy of a rule in the browser that drifts from the API (XVI).

## Decision

1. **The workspace manifest is the single source** (`apps/web/src/lib/workspaces.ts`). Navigation, home tiles, server guards and the route-walking tests all read it, so a screen cannot be reachable in one place and missing in another. Home is outside the manifest by design.
2. **A control is absent, not disabled, without its right.** `Can` omits it; `MutatingAction` omits it and marks the element `data-mutates="true"`. The read-only tests count that marker (0 for the executive on every route), and a static scan fails a screen that has buttons but no marker unless it is listed as read-only. The server guard `requirePermission` is a convenience; the API enforces every right on every request.
3. **The badge shows a stored status, never a guess.** `EvidenceBadge` maps the stored status to AI hypothesis, Buyer-confirmed, Observed or Unconfirmed; only a stored `ai_hypothesis` yields "AI hypothesis". A drift test fails when a domain status has no label. A value with no stored status reads "Unconfirmed, no status stored".
4. **The drawer resolves evidence from existing reads** (`evidence-resolvers.ts`): one resolver per kind with resolved, unavailable, error and no-resolver states. No new API was added for it; a kind without a resolver says so.
5. **Home tiles compose existing reads** and load independently, capped at 200 rows and showing the top 3, so one slow read never delays the others. "Overdue" is computed in business time (America/New_York) from the rules of the owning features, including the five-business-day Offer 6 scoping target.
6. **Browser tests mint the session cookie** with `next-auth/jwt` instead of signing in through an identity provider, against the real Auth.js decoding and the real guards. The e2e stack uses a synthetic issuer so the sign-in page renders.
7. **The proxy keeps sessions honest and carries the return path.** `src/proxy.ts` (Next.js 16's name for middleware) runs Auth.js so an idle session is dropped and an active one extended, and sets `x-pathname` so a guard can send a signed-out person to sign in with `callbackUrl`. `safeReturnPath` keeps only a same-origin path; anything else is `/`. `serverIdToken` applies the same session policy on the request itself. Nothing is stored in browser storage.
8. **A typed client from the contracts.** `openapi-typescript` generates declaration files from the feature contracts (checked for freshness by a test); `openapi-fetch` carries calls through the same-origin proxy. Older screens keep their small facades.
9. **New front-end dependencies** (research R-16): Tailwind 4, class-variance-authority, clsx, tailwind-merge, lucide-react, Radix primitives (dialog, tabs, select, tooltip, slot, label), `@tanstack/react-table` 8.21.3 (9 was tried first; its API differs materially, so the task's 8.x fallback was used), Recharts, openapi-fetch, and for development openapi-typescript and `@axe-core/playwright`.

## Consequences

- No model is called anywhere in this feature.
- Opening a screen writes no success audit record (checked in the PHI walk).
- Two gaps in earlier work were closed because the screens needed them: the contacts, roles and evidence routes of the feature 002 contract were never served over HTTP and now are; and the same-origin proxy forced a JSON content type, which broke the CSV import.
- Mutating controls are marked by a vocabulary-based codemod plus hand fixes, then checked by the static scan and the executive walk; a control missed by both would need a new label outside the vocabulary.
