# Implementation Plan: Qualification and Paid Scope

**Branch**: `008-qualification-paid-scope` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/008-qualification-paid-scope/spec.md` (clarified 2026-12-02)

## Summary

Record what is known about a buyer after a held workshop, decide by plain rules whether the account is sales-qualified, and only then allow a scope request for a paid engagement. A **qualification** belongs to one held workshop and holds eleven **facts**: the ten dimensions plus the budget owner that the funding path owns. Each fact has its own status, source, date, evidence and history, and a confirmation by a person needs evidence that is a statement by someone at the buyer organisation for the economic buyer, owner, budget owner, funding path and problem. A **versioned rule set** (data chooses among four conditions that code defines) is applied by a **pure evaluator** to give a stored, explainable sales-qualified result per offer; Offer 5 is never sales-qualified and that is in code. A **qualification agent** may draft an assessment from the finalised findings and pasted notes, but its schema has no way to say `confirmed`, so an attempt fails whole. A person records the **outcome** (qualified only while the rules say so; not qualified and defer need a reason from the fixed list). A **scope request** for a Sender Readiness Sprint or an Input Audit is created only while the qualification is sales-qualified and the latest outcome does not block, holds formats, sources, senders, use case and environment, and has no price, staffing, service-level or warranty field. A **scoping-call list** surfaces Offer 6 workshops that are due or overdue.

Technical approach (details in [research.md](research.md)): follow the feature 001 to 007 architecture. Behaviour lands in the `qualification` module (and `opportunities` for the scope request), pure rules in `packages/domain/src/qualification`, persistence on the interim SQLite adapter behind `Tx` (ADR-015) with forward-only migrations `0025` and `0026`, audit in the same transaction as every change including refusals, events through the outbox, and the PHI guard on every text.

**Important decisions and departures**: (1) the rule set is versioned **data** over four code-owned conditions, and Offer 5 and any offer without a rule are never sales-qualified in code, so data cannot redefine them (R-05); (2) the assistant's output schema allows only `hypothesised` and `unknown`, so a confirming output fails validation and is audited, rather than being stripped (R-07); (3) **eleven** fact rows, the eleventh being the budget owner, so the Offer 6 condition has its own status and evidence (R-02); (4) there is **no separate funding-path table**, a departure from the plan input, because the funding path is already a fact and a second table would copy its status (R-16); (5) the table the plan input called `sql_rule` holds one **version of the whole rule set** per row; the one the input called `qualification_assessment` is the assistant's draft, and the container is `qualification`; (6) the confirm operation is restricted by a new `qualification.confirm` permission, and rule approval needs a different person from the proposer (R-13); (7) qualification and scope facts are read through three new read-only exports from `workshops` and one from `offers`, with no cycle (R-01); (8) the "needs review" and "no longer supported" flags are computed when read, never stored (R-03, R-10); (9) the business source sections, the role mapping, the first rule set, the targets and the departure above are hypotheses (open question #56).

## Technical Context

**Language/Version**: TypeScript (strict) on Node.js 22 LTS; pnpm workspaces (unchanged)

**Primary Dependencies**: Fastify 5 + zod-to-openapi, Zod 4, `node:sqlite` via `@gtm/db`, uuid v7, Next.js / React for the screens. **No new dependency.**

**Storage**: interim SQLite (ADR-015); migrations `0025_qualification.sql` and `0026_scope_request.sql`; triggers refuse UPDATE and DELETE on the append-only tables in [data-model.md](data-model.md) and fix the columns that may not change; every new column registered in `COLUMN_CLASSIFICATION`. No new file storage.

**Testing**: Vitest (unit, integration, contracts). Table-driven tests over the rules (every combination of met and unmet conditions for Offers 1 and 6, Offer 5 and a missing offer, every fact status, email-only funding, public-evidence-only buyer, two rule versions), the fact-change rules, the business-day arithmetic and the wording check; the assistant with the fake model (a confirming output, an unknown person, an unsupported quote and an injection string have no effect on any fact or on the rule result); outcomes and scope requests through the real services; the OpenAPI contract test with the existing helper, including the check that every operation has a test; the audit-coverage test extended to every write; a column check that no table holds a price, staffing, service-level or warranty column; Testing Library for the workspace; an always-on integration test for the tails of Scenarios A and B and for `metro-health-partners` and `coastal-hie`; Playwright for the workspace on request.

**Target Platform**: Linux (same containers as 001 to 007). No new job, no new provider.

**Project Type**: Web application, modular monolith (`apps/api`, `apps/web`, `packages/*`).

**Performance Goals**: a qualification read, a fact save, a confirm and an evaluation each under 300 ms; a model draft within its call timeout (30 seconds); the due list under 500 ms for a year of workshops; a lead can record or change one fact in under a minute (spec SC-006).

**Constraints**: non-PHI business data only (the guard on every text; a refusal stores nothing); no model call in any rule, confirmation, outcome, eligibility or scope decision; the model only drafts, and nothing it returns is stored as a fact until a person accepts it, and then only as hypothesised or unknown; no message of any kind is sent; no price, budget figure, staffing, service level or warranty anywhere; unknown is never shown as a gap or as none; events carry identifiers only.

**Scale/Scope**: a few qualifications a week; 2 active offers with rules; 14 new tables; 24 operations over 21 paths; 5 events; 6 permissions; 1 list page and 1 workspace; 1 AI contract; no new provider interface.

Numeric defaults (the five-business-day target, the two-day "approaching" window, the notes limit, the model cap) and the first rule set are hypotheses, configurable, listed in research R-19 and open question #56.

## Constitution Check

*GATE: passes before research; re-checked after Phase 1 design (end of section).*

| # | Principle | Plan response | Status |
|---|---|---|---|
| I | Evidence before inference | A confirmed fact needs an evidence link, and the five rule-bearing facts need a buyer-organisation statement; each draft item cites evidence ids or note quotes. | Pass |
| II | Buyer-confirmed vs assumption | Facts keep status, source and date; a model cannot confirm (schema); economic buyer, funding path and authority are never inferred from a title (typed by a person only). | Pass |
| III | Provenance | Fact versions, evaluations (rule version and facts read), drafts (model, prompt, schema), outcomes and revisions record who, when and why. | Pass |
| IV | Non-PHI by default | Every text passes the guard; notes are not stored; scope text is checked for credentials and addresses. | Pass |
| V | No unsupported claims | No price, staffing, SLA or warranty field exists and text stating one is refused. | Pass |
| VI | ICP focus | Only Offer 1 and Offer 6 workshops can be qualified; other offers have no rule. | Pass |
| VII | Buyer value before volume | "Not qualified" and "defer" are first-class outcomes with required reasons; the rule result cannot be overridden upward. | Pass |
| VIII | Human approval | Confirming a fact and recording an outcome need a restricted permission held by a person; rule changes need a second person; an assistant never confirms or commits scope. | Pass |
| IX | Deterministic rules | The sales-qualified rules, fact changes, business days and wording checks are plain, versioned, table-tested code. | Pass |
| X | Structured AI outputs | One schema-validated contract; an invalid or confirming output is rejected whole and audited. | Pass |
| XI | Untrusted input | Findings, evidence and pasted notes are data blocks; an injection test proves they change nothing. | Pass |
| XII | Explainable | Each condition shows met or unmet with why and what would meet it; each draft item cites its support. | Pass |
| XIII | Capacity first-class | Not touched; booking and capacity stay in 005 and 007. | Pass |
| XIV | Privacy and minimisation | Names and roles only; events carry identifiers; suppressed people are flagged, nothing is sent. | Pass |
| XV | Provider independence | The model sits behind the gateway with its fake; no other provider. | Pass |
| XVI | Modular monolith | Other modules are reached only through their public indexes; `opportunities` imports `qualification` one way; no cycle. | Pass |
| XVII | Test before autonomous action | Rules and the fact state machine are test-first; the model is never autonomous. | Pass |
| XVIII | Hypotheses labelled | The first rule set, the targets, the role mapping and the category list are labelled hypotheses. | Pass |
| Eng. standards | strict TS, forward-only migrations, idempotent handlers, correlation IDs, redacted logs | Same mechanisms. | Pass |
| Security baseline | RBAC, audit every change, TLS | 6 new permissions, two restricted; audit in-transaction including refusals. | Pass |
| Quality gates | clarify ✔, analyze, converge; 80% coverage on `packages/domain` | New pure code covered by table tests. | Pass |

**Gate result (pre-research)**: PASS, with the eleventh fact row, the no-funding-table departure and the `sql_rule` and `qualification_assessment` naming recorded under Complexity Tracking.

**Post-design re-check**: PASS. Items flagged for confirmation (open question #56): the role mapping, the five-day target, the first rule set, the departure from the plan input, and one open scope request per qualification.

## Project Structure

### Documentation (this feature)

```text
specs/008-qualification-paid-scope/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R-01 to R-20
├── data-model.md        # Phase 1: tables, typed values, states, events, permissions
├── quickstart.md        # Phase 1: run and validation guide
├── contracts/
│   └── qualification.openapi.yaml
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
packages/domain/src/
├── qualification/{dimensions,facts,rules,evaluate,outcome,scoping,wording,scope}.ts   # pure rules and schemas
└── events/feature008.ts                                                                # strict event payloads
packages/ai-contracts/src/
├── qualification.ts                                  # assessment schema and verifier input
└── prompts/qualification-assessment.md
packages/db/
├── migrations-sqlite/0025_qualification.sql  0026_scope_request.sql
└── src/classification.ts                             # + seed of rule version 1
apps/api/src/modules/
├── qualification/{repository,service,facts,evidence,rules,evaluation,assistant,outcome,scoping,events,routes,index}.ts
├── opportunities/{repository,scope-requests,routes,index}.ts
├── workshops/index.ts                                # + 3 read-only exports
├── offers/index.ts                                   # + paidEngagementType read
└── providers/llm-gateway.ts                          # ModelInput gains `qualification`
apps/api/src/{qualification-stack.ts,app.ts,config/index.ts}   # composition and settings
apps/web/src/
├── app/qualifications/{page.tsx,qualifications-view.tsx}
├── app/qualifications/[id]/{page.tsx,qualification-workspace.tsx,conditions-panel.tsx,facts-panel.tsx,assistant-panel.tsx,outcome-panel.tsx,scope-panel.tsx}
├── app/workshops/[id]/workshop-workspace.tsx         # + link "Qualification"
├── components/nav.tsx                                # + "Qualification"
└── lib/qualification-api.ts
tests/fixtures/qualification/                         # org facts, notes, scripted model outputs
docs/adr/ADR-022-qualification-and-scope-rules.md
```

**Structure Decision**: Option 2 (web application / modular monolith) exactly as 001 to 007. `qualification` and `opportunities` are filled in; `workshops`, `offers` and `providers` gain only the small additions listed. Public functions later features call: the qualification's latest evaluation and current outcome (feature 011 intent, feature 012 pipeline) and the five events; none exposes an amount.

## Dependencies and ordering

- **Feature 007**: the held workshop, its finalised findings and the draft Input Audit scope (read through three new exports). **Feature 005**: offers, paid engagement types and their active status. **Features 002 to 004 and 006**: contacts, suppression, evidence records and hypotheses. **Feature 001**: the PHI guard, the gateway, quarantine records and the audit trail.
- **Order**: pure rules first and test-first (facts, rules and evaluator, wording, business days), then the tables, then fact and evidence services with routes, then evaluations, the outcome and the rule set, then the assistant contract and service, then the scope request in `opportunities`, then the scoping-call list, then the screens and the scenario tests.
- Feature 009 may later use the outcome to choose follow-up; feature 011 will read the evaluation and outcome; feature 012 will read the five events and the evaluation. None of them gets an amount from this feature.

## Complexity Tracking

| Item | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| An eleventh fact row for the budget owner | The Offer 6 rule needs the budget owner with its own status and evidence, and one mechanism already gives that | A field inside the funding-path value would carry no separate evidence or history |
| No `funding_path_assessment` table | The funding path is already a fact; a second table would copy its status | A second table would need syncing and could disagree with the fact |
| Rule sets as versioned data over code-owned conditions | The spec asks for versioned, configurable rules, and the conditions must stay testable and unforgeable | A free expression language would add a second thing to secure and test; hard-coded rules cannot be versioned |
| A schema that cannot express `confirmed` | The plan input requires that an AI attempt to confirm fails | Stripping `confirmed` after the fact would hide the attempt |
| `opportunities` reads `qualification` one way, with flags computed on read | Avoids a cycle and avoids storing a state that can go stale | Storing a "supported" flag would need updating on every fact change |
| `sql_rule` holds a whole rule set per row | One row is one version, which is the simplest append-only history | A row per offer per version would make a consistent set harder to read and approve |
