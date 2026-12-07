# Analytics fixtures (feature 012)

Synthetic only: the organisations of `docs/context/04-acceptance-scenarios.md` and Scenarios A, B and C. Nothing
here is real data. Every address uses `example.org` or `.example`.

- `events-core.json`: one fixed, ordered script. The test harness (`apps/api/test-support/pipeline-harness.ts`)
  plays each step through the real services of the owning features, so the outbox and the owning records are the
  real ones. `day` is days after the harness start time. Steps are the harness's vocabulary, not event names: it seeds the owning records the step describes and publishes the matching event at that time (an accepted invitation is a `nba.decided` accept).
- `experiment-cohorts.json`: cohorts for the Offer 1 validation tests (4 held, 5 held, 5 held with 2 findings
  missing, and one with a suppressed contact).
- `periods.json`: the periods and the ICP and offer filters used by the reconciliation tests.

The reconciliation tests do NOT read expected totals from these files. They recount from the owning records
through the public reads, independent of the analytics ledger.
