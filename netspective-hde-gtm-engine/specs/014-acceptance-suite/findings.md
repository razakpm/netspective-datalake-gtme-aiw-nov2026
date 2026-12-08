# Findings: first full acceptance run

**Run**: 2026-12-08, `CI=true pnpm test:acceptance`, 243 tests in 22 files at the time of measurement, 0 failing.
**Known failures registered**: none (`tests/acceptance/known-failures.json` is empty).

No check failed against the merged product, so there is no bug ticket to raise and no product code was changed (FR-018). The items below are observations made while building the suite. They are not failures, but each is a place where an owning feature may want to look. None blocks merge.

## Observations

| # | Owner | Observation | Proposed follow-up |
|---|---|---|---|
| 1 | 002 / 005 | `limitInForce` ties when two capacity-limit changes carry an identical `setAt`: the first recorded wins. Real use makes identical timestamps unlikely, but a frozen clock exposes it. Scenario G advances the clock between changes to avoid it. | Decide the tie rule in the feature 005 spec (latest recorded wins) and add a test there. |
| 2 | 009 / 004 | Approving outreach in Scenario A needs buyer-confirmed evidence on the hypothesis, or a cluster of three same-type approved signals. The scenario text of `docs/context/04-acceptance-scenarios.md` does not say which, and the scenario uses the cluster. | Clarify in the scenario document which path A takes. |
| 3 | 002 / 006 / 009 | An account with no `country` is silently not eligible for a campaign (jurisdiction rule), and the ICP fit is unknown until evidence is seeded. Both are by design but are easy prerequisites to miss. | Mention both as prerequisites in the scenario document. |
| 4 | 001 | Several modules stamp rows (`audit_event.occurred_at`, `account.created_at`) from the real clock rather than the fixture clock, so time-dependent assertions on those columns cannot be made against fixture dates. Business rules that matter to the scenarios (session dates, capacity periods, the five-business-day target) do read the fixture clock. | Consider injecting the clock into the audit writer and the account import in a later feature. |
| 5 | 014 | The reserved-domain check had to allow-list `contacts-invalid.csv` (a personal mail domain, kept to prove rejection) and ten fixtures that hold deliberate prohibited samples. All are listed with reasons in `synthetic.acc.test.ts`. | None; the list is the audit trail. |

## Not verified

- The `acceptance` job has not run on GitHub; only the command was run locally. Marking it a required check is a repository setting a maintainer applies (see `quickstart.md`).
- Manifest owner requirement ids come from the constitution and the specs' numbering; the entries marked as principle-level (evidence, buyer-confirmed, first-party engagement) use the owning feature's first requirement and should be tightened when those specs are next reviewed.
