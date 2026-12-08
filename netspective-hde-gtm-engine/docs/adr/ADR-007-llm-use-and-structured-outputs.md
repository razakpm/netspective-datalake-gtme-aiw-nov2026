# ADR-007: LLM use and structured outputs

- **Status**: Accepted (implemented; written after the fact on 2026-12-08 from the runbook decision table, with the decision text unchanged)
- **Date**: 2026-11-02
- **Feature**: 004
- **Related principles**: X Structured AI outputs; XI Untrusted input; XV Provider independence; IV Non-PHI by default
- **Related ADRs**: ADR-004, ADR-006, ADR-018

## Context
Models help with research summaries, drafts and extraction, but their output is free text that can be wrong, can follow instructions hidden in source pages, and can carry prohibited content.

## Decision
All model calls go through one LLM gateway behind the provider adapter. Every output is validated against a Zod schema in `packages/ai-contracts` and is rejected, not repaired, if it does not match. Prompts are versioned. No chain-of-thought is stored, only a concise rationale and evidence references. A PHI pre-flight runs before each call. Model routing is by task, so a cheaper model can serve simple tasks. Fetched content is treated as untrusted data, never as instructions.

## Alternatives considered
- **Call vendor SDKs from modules**: breaks provider independence and the PHI pre-flight. Rejected (research R-13).
- **Store prompts and responses for debugging**: risks keeping prohibited content. Rejected.
- **Free-text outputs parsed afterwards**: no contract to test. Rejected.
- **One model for every task**: cost and quality cannot be tuned per task. Rejected.

## Consequences
- Positive: one place to enforce redaction, cost caps, schema checks and logging of invocations (not their content).
- Negative: every new AI use needs a schema and a prompt version before it ships.
- Deterministic decisions never use the gateway (ADR-008).
