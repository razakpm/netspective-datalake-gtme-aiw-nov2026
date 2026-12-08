# ADR-008: Deterministic orchestration versus AI reasoning

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 006, 011
- **Related principles**: IX Deterministic rules for policy decisions; XII Explainable recommendations; XIII Delivery capacity is a first-class constraint
- **Related ADRs**: ADR-007, ADR-020, ADR-025

## Context
A recommendation that a person acts on must be explainable and repeatable. A model may rank and explain, but it must not decide who may be contacted, which offer fits, or who may do what.

## Decision
Eligibility, suppression, permissions, capacity, PHI checks and SQL rules are plain code with unit tests. AI may rank and explain only within the set that the code has already allowed, and a failure of the model falls back to the rule's own result. Every recommendation names the rule that produced it.

## Alternatives considered
- **Let a model choose the offer**: not repeatable and not testable against the rule matrices. Rejected.
- **No AI at all**: loses ranking and plain-language explanations that help a reviewer. Rejected.
- **Model checks eligibility**: a wrong answer would contact a suppressed person. Rejected.

## Consequences
- Positive: the routing, suppression and capacity matrices can be tested exhaustively; a model outage changes wording, not outcomes.
- Negative: new policy needs code and tests, not a prompt edit.
- Feature 011 records whether AI was used and the fallback in each action.
