# ADR-009: Human approval for outbound messages and commitments

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 009
- **Related principles**: VIII Human approval for external commitments and outbound communication; V No unsupported claims; II Buyer-confirmed facts are distinct from assumptions
- **Related ADRs**: ADR-019, ADR-023, ADR-024

## Context
Anything that leaves the system or commits the company, such as an email, a reply, a restricted claim or a policy change, is the company's act. The engine is not allowed to take it on its own.

## Decision
Approval records gate every send, every reply, every restricted claim and every policy change. The approver is a person with the right, recorded with the exact text approved; a change to the text needs a new approval. An AI or system actor cannot approve, and cannot confirm a buyer statement, a funding path or authority.

## Alternatives considered
- **Auto-send low-risk messages**: no definition of low-risk survives a mistake. Rejected.
- **Approve a template, send variants**: the person has not seen the exact text. Rejected.
- **Approval by any signed-in user**: ignores the designated approvers (open question #21). Rejected.

## Consequences
- Positive: nothing leaves without a person's approval of its exact text; the audit shows who approved what.
- Negative: throughput is bounded by approvers.
- Restricted claims need two people (service lead and marketing approver) by default.
