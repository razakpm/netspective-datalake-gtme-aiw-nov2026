# ADR-026: A lightweight pipeline from events, a person-only experiment decision, and analytics from an outbox-fed ledger

**Status**: Proposed (feature 012)  **Date**: 2026-12-07

## Context

Feature 012 adds the pipeline, the Offer 1 validation experiment and GTM analytics. The risks are the constitution's: an invented or hypothesised value (I, II, V), an automated stage or decision standing in for a person (VIII), numbers that do not match the records (III), a number shown without its label as a hypothesis (XVIII), and modules reaching into each other's tables (XVI). SQLite (ADR-015) has views but no materialised views, and no dispatcher runs in the process (ADR-023).

## Decision

1. **Stages advance from the owning features' events, forward only.** The job `opportunities.watch` reads the outbox from its own cursor and applies the mapping `pipeline-stages-1` with the pure `advance`: skipped stages are written as `inferred`, events before `go_live_at` as `backfilled`. One open opportunity per account is a partial unique index. The system opens an opportunity only for an account that has never had one and is not excluded. A correction never moves it back: it sets the flag `trigger_corrected` (and an exclusion sets `icp_excluded`) for the owner.
2. **A person moves it anywhere else, with a reason.** Moves to "proposal", backward, or to a closing stage, and every closing outcome, are a person's: AI and system actors are refused (`human_required`) and audited. "Qualified" needs the SQL rule met and a qualified outcome; "won" needs "proposal". A closed opportunity is final; re-engaging opens a new one linked to it.
3. **No deal value, forecast or probability exists.** The only amount is a buyer-confirmed value a person records against evidence that resolves to a buyer-confirmed statement. It is append-only, classified confidential commercial, readable only with `opportunities.value.read`, and removed from every response and export for everyone else. Its amount is never written to an audit record or an event.
4. **Outcomes and feedback are append-only.** An outcome cites hypotheses as material for feature 004's review and never changes one; a correction is a new row. Qualification events are added to the opportunity's history from the outbox, one per source event.
5. **The experiment's counts come from the owning records through pure rules.** `countCriteria`, `evaluatePassBar` and `canDecide` are plain code over a typed snapshot. Criteria are counted per held session (findings are per session). A criterion is incomplete whenever records needed to count it are missing, whatever the count. "Pass" is refused unless every criterion is met, with no override, and a database trigger repeats the check. Only the restricted `experiments.decide` holder, a person, decides. A fallback is a recorded suggestion and changes no rule, ICP, routing or offer.
6. **Analytics read an outbox-fed fact ledger through SQL views.** `analytics.ingest` appends one fact per relevant event (unique on source event, kind and subject), so replaying from the start rebuilds it and the first run is the go-live backfill. Four views over the ledger give the funnels and the stage reached. Operations figures that need no event (effort, AI cost, capacity, response times) are read at query time through the owning modules' public reads. Every figure shows its filters and the time it was computed; "no data" and "not applicable" are distinct.
7. **Targets are append-only versions**, each labelled hypothesis, measured or replaced; a KPI without one reads "to be provided". Updating one needs the restricted `analytics.targets.manage`.
8. **The CRM is optional, push-only and off by default.** With a provider configured, each creation, stage change, outcome and value is queued in the same transaction as the change and sent in order by `crm.push` with retries; a failure never blocks or undoes the change and a lasting one is audited and listed. Nothing is pulled but the CRM's own reference. The payload type admits only a name, a reference, a stage, a time, a reason code and the value. No real adapter exists until an ADR picks one (open question #15).
9. **Module boundaries.** `opportunities` never imports `analytics`; neither imports `intent` (next best action decisions arrive only as `nba.decided` events); each reads other modules through their public index and writes only its own tables. Two small events were added to owning modules: `scoping_call.recorded` (qualification) and `workshop.no_show` (workshops).

## Consequences

- No model is called anywhere in this feature.
- Every funnel step equals an independent recount of the owning records for the fixed synthetic event set (0 differences).
- The stage mapping, reason lists, KPI definitions, report list, pass-bar counting rules, seeded targets, CRM retry count and role mapping are labelled hypotheses (open question #61).
- The ledger is at most one watcher interval behind the outbox, which meets "refreshed at least hourly"; `POST /analytics/refresh` runs it at once.
