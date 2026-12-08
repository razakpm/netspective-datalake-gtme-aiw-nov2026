# Quickstart: Cross-feature Acceptance Suite

## Prerequisites

Features 001 to 013 merged; `pnpm install` done. No network, container or credential is needed.

## Run

```bash
pnpm test:acceptance          # all scenarios, corpora and matrices, shuffled
pnpm test:acceptance -t "G."  # one scenario's steps
pnpm acceptance:report        # after a failing run: the owner-tagged failure report
pnpm acceptance:repeat        # V12: three runs plus a reseeded run, compared test by test
```

## Validation scenarios

| # | Check | Run | Expect |
|---|---|---|---|
| V1 | Scenarios A to G | `pnpm test:acceptance scenarios` | Every step passes; nothing sent |
| V2 | Scoping only if the SQL rule is met (Scenario A) | the A scoping steps | Offered when met; defer or nothing otherwise |
| V3 | Unknown stays unknown (Scenario B) | the B trace steps | Unknowns listed, never negative |
| V4 | First-party, not intent (Scenario C) | the C steps | Logged as engagement; routing explained; download counted apart |
| V5 | PHI boundary (Scenario D) | the D steps | Blocked or quarantined; not in a log, event or model call; audit event |
| V6 | Claims (Scenario E) | the E steps | Each phrase flagged; not approvable without a claim and evidence |
| V7 | Suppression (Scenario F) | the F steps | No message for `pat.unsubscribed@example.org` |
| V8 | Capacity (Scenario G) | the G steps | Offer 6 not recommended; alternative with explanation |
| V9 | Claim, PHI and injection corpora | `pnpm test:acceptance guardrails` | Each sample as expected; 0 benign flagged; rule ids reported |
| V10 | The four matrices | `pnpm test:acceptance matrices` | Complete, 0 disagreeing rows |
| V11 | A broken sample fails | add a bad sample to a copy of a corpus | The run fails and names the sample and owner |
| V12 | Repeatable | run three times; run shuffled | Identical results |
| V13 | No real call | the setup guard | A stray `fetch` fails the test by name |
| V14 | Scope | `scope.acc.test.ts` | Only tests, fixtures, tools, docs, CI and config changed (the diff runs in CI on `014-*` branches only, so other features' pull requests are not blocked) |
| V15 | Coverage report | `coverage.acc.test.ts` | Lists covered and unchecked rules; no expired known failure |
| V16 | CI | open a pull request | The `acceptance` check runs, is required, and uploads artifacts on failure |

See [contracts/acceptance-suite.md](contracts/acceptance-suite.md) for the file formats and [data-model.md](data-model.md) for their fields.

## Measured run time

`CI=true pnpm test:acceptance` on a developer machine (WSL2): about 23 s wall-clock for 22 files and 243 tests. The slowest tests are the mutation controls (about 5 s and 3 s, each starts a child run) and Scenario A (about 2 s). The 15-minute budget is therefore very loose; CI install time will dominate. This is a measured local figure, not a CI figure.

## Confirming the required check (V16)

The `acceptance` job is defined in `.github/workflows/ci.yml`. Marking it required is a repository setting a file cannot hold. This repository uses a ruleset ("Require status checks to pass", Settings, Rules, Rulesets) on the default branch, not classic branch protection, so the classic `branches/main/protection` endpoint answers 404. To confirm it is required:

```bash
gh api repos/{owner}/{repo}/rules/branches/main \
  --jq '.[] | select(.type=="required_status_checks") | [.parameters.required_status_checks[].context]'
```

The output must list `acceptance`. A pull request that breaks an acceptance step then shows the job red and merge blocked.
