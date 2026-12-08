# ADR-012: Integration-first CRM, calendar and email

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 009, 012
- **Related principles**: XV Provider independence; XVI Modular monolith first; VII Buyer value before automation volume
- **Related ADRs**: ADR-006, ADR-023, ADR-026

## Context
The engine supports decisions and evidence. A company that already has a CRM, a calendar and an email system should not have to move to the engine's copies, and the engine should not become a second CRM.

## Decision
The engine is not a CRM. A CRM sync is optional, push-only and off by default; there is no real CRM adapter until an ADR picks one (open question #15), and CSV export covers reporting. Calendar and email sit behind provider adapters with fakes. One email provider is supported in the MVP.

## Alternatives considered
- **Build CRM features**: scope far beyond the validation need. Rejected.
- **Two-way CRM sync**: conflict handling and data egress for no MVP benefit. Rejected.
- **Several email providers in the MVP**: more adapters to test before the first send is proven. Rejected.

## Consequences
- Positive: small surface; each external service can be swapped behind its interface.
- Negative: people may re-key data into their CRM until a sync is chosen.
- A pushed record's type admits only a name, a reference, a stage, a time, a reason code and a buyer-confirmed value.
