# ADR-005: Configurable, versioned ICP and offer catalog

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 002, 005
- **Related principles**: VI ICP focus; IX Deterministic rules for policy decisions; XVIII Hypotheses are labelled
- **Related ADRs**: ADR-008, ADR-019, ADR-020

## Context
The two ICPs, the routing rules, the offers and the SQL qualification rules are business judgement that will change as the validation experiment produces evidence. Hard-coding them would hide each change and make past decisions unexplainable.

## Decision
ICPs, routing rules, offers and SQL rules are versioned configuration. A change creates a new version and needs an approval record; earlier versions are kept so a past recommendation can be explained with the version in force. The rules are evaluated by plain code, not by a model. Thresholds start as labelled hypotheses.

## Alternatives considered
- **Constants in code**: every change is a release and past decisions lose their rule version. Rejected.
- **Editable in place**: no history of what applied when. Rejected.
- **Free-form rule engine**: more power than the two ICPs need, and harder to test. Rejected.

## Consequences
- Positive: recommendations carry the rule-set version; a change is reviewable and reversible.
- Negative: an approval step for every change; a version table for each kind of configuration.
- Expanding beyond the two ICPs is a versioned override, not a code change.
