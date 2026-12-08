# ADR-028: A cross-feature acceptance suite on the real composed API, with generated matrices, replayed corpora and a mutation control

**Status**: Proposed (feature 014)  **Date**: 2026-12-08

## Context

Features 001 to 013 each test their own behaviour. The constitution (XVII, Quality Gates) also requires that scenarios A to G stay green and that guardrails are checked across features. Nothing yet proved that the pieces work together, or that a guardrail still fires after a change elsewhere.

## Decision

1. **A separate Vitest project, `acceptance`**, over `tests/acceptance/**/*.acc.test.ts`, shuffled, with its own setup file. Other projects never pick these files up. It is a pnpm workspace package, `@gtm/acceptance`, so `pnpm -r typecheck` covers it.
2. **Scenarios run on the real composed API** (`buildIdentityFixture`): in-memory SQLite, fake providers, a fixed clock. A fresh stack per scenario; no rows shared. Steps are named and failures are prefixed `[feature requirement] step id`, so a failing line names the owning spec.
3. **No real call, ever.** The setup file makes `fetch`, `http(s)` and `net` throw `AcceptanceNetworkError`. A synthetic-data test runs the PHI guard over every fixture and acceptance file and checks email domains; deliberate prohibited samples sit on a short, reasoned allow-list.
4. **Matrices are data, expected values are generated from the specs.** `tools/acceptance-matrices.mjs` writes JSON from the owning specs, never by calling product code, so the product cannot mark its own homework. A completeness test checks the cross-product of dimensions; a row test evaluates the product's rule for each row.
5. **Corpora are replayed, not copied.** The claims, PHI and prompt-injection fixtures of the owning features are replayed at every entry point (PHI: body, query, header, file name and the model pre-flight).
6. **The suite tests itself.** Negative controls (a broken sample must fail), a mutation control (a changed matrix value, a disabled claim rule, a weakened PHI rule, a flipped Scenario F assertion must each fail the run, naming the owner), a clock scan, and a repeat script (`pnpm acceptance:repeat`) that compares three runs and a reseeded run.
7. **Tests only, enforced.** `scope.acc.test.ts` diffs against `origin/main` in CI and fails on any change under `apps/*/src` or `packages/*/src`. A defect found goes to `findings.md` and, if it must be tolerated, to `known-failures.json` with a ticket and a 30-day expiry; an expired entry fails the run.
8. **Coverage is a manifest.** `manifest.json` lists each guardrail with its owner and checks; `coverage.acc.test.ts` fails on an unresolved check, a required guardrail with none, or an expired known failure, and prints the unchecked rules.
9. **CI**: an `acceptance` job (full history for the scope guard) runs the suite, renders the failure report with matched content redacted, uploads results on failure and writes the run time to the job summary with a warning over 15 minutes. Making it a required check is a repository setting.

## Consequences

- A change to a guardrail that is not mirrored in the owning spec fails here first, with the owner named.
- The suite is quick (about 23 s locally), so it can run on every pull request.
- Matrices need regenerating when a spec changes a rule; the generator is the place to do it.
- No product behaviour was added. Observations made while building it are in `specs/014-acceptance-suite/findings.md`.
