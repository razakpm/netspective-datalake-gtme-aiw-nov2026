# ADR-011: Delivery capacity in offer routing

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 005, 006
- **Related principles**: XIII Delivery capacity is a first-class constraint; VII Buyer value before automation volume; IX Deterministic rules
- **Related ADRs**: ADR-020, ADR-008

## Context
Offers are delivered by a small team. Promising a session the team cannot deliver harms the buyer and the validation experiment, however good the fit is.

## Decision
Capacity is a hard eligibility constraint, not a preference. Each offer has a capacity per period (defaults are hypotheses: Offer 1 three sessions a week, Offer 6 three a month). A booking consumes capacity, and routing excludes a full offer and says why. Changing a limit is a recorded, permissioned action.

## Alternatives considered
- **Capacity as a ranking weight**: a full offer could still be recommended. Rejected.
- **Check capacity only at booking**: the buyer would be offered something that cannot be delivered. Rejected.
- **Spreadsheet outside the system**: the routing rule cannot read it. Rejected.

## Consequences
- Positive: a recommendation never offers a full slot; the home dashboard can show capacity from the same data.
- Negative: someone must keep limits current.
- The numbers stay labelled hypotheses until measured against actual delivery effort.
