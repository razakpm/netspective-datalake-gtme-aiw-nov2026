# ADR-003: Evidence and provenance-first signal model

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 003
- **Related principles**: I Evidence before inference; II Buyer-confirmed facts are distinct from assumptions; III Provenance for everything; XVIII Hypotheses are labelled
- **Related ADRs**: ADR-017 (immutable observations), ADR-018, ADR-027

## Context
The engine turns public and first-party observations into hypotheses about an account. If a conclusion can stand without the observation behind it, a person cannot check it, and an AI guess can be mistaken for a fact.

## Decision
Signals are observations with full provenance (source, time, how it was captured). Conclusions, such as hypotheses and recommendations, reference evidence rather than restating it. The status taxonomy is fixed: observed, buyer_confirmed, derived_interpretation, ai_hypothesis, unverified_assumption, contradictory. Only a person confirms a buyer statement.

## Alternatives considered
- **Free-text notes per account**: no provenance and no way to filter by status. Rejected.
- **Store conclusions only**: loses the evidence a reviewer needs. Rejected.
- **Open-ended status values**: the badge and the weakest-status rule could not stay consistent. Rejected.

## Consequences
- Positive: every value can be traced to evidence; the operator interface shows one badge per value from the stored status only (ADR-027).
- Negative: capturing provenance adds fields to every signal and every conclusion.
- Changing the taxonomy needs a new ADR and a migration, and the badge-mapping drift test in feature 013 fails until labels are updated.
