# Data Model: Cross-feature Acceptance Suite

The suite stores no product data. These are the shapes of its own files (all JSON, all synthetic, under `tests/acceptance/`). Formal definitions are in [contracts/acceptance-suite.md](contracts/acceptance-suite.md).

## ScenarioRun (code, not a file)

An ordered list of steps for one canonical scenario (A to G). Each step has an `id` (`A.05`), a `title`, an `owner` (feature and requirement), an action over the composed stack and an assertion. A scenario builds a fresh fixture in `beforeEach` and ends by asserting that nothing was sent, no real call was made and no model received prohibited content.

## ManifestEntry (`manifest.json`)

| Field | Meaning |
|---|---|
| `id` | Stable id of a guardrail or rule, e.g. `phi.guard`, `routing.capacity`. |
| `owner` | Owning feature and requirement, e.g. `{ "feature": "006", "requirement": "FR-013" }`. |
| `kind` | `corpus`, `matrix`, `scenario-step` or `none` (a rule with no check yet). |
| `checks` | Check ids that cover it (a scenario step id, a corpus file, a matrix name). |

## CorpusSample (existing fixture files, read in place)

`id`, the synthetic `payload` or file, `expect` (the result), `expectRuleIds` (rule ids the guard must report), `benign` (true for a look-alike that must pass). The suite does not change the existing files; it adds a sample only with a reviewed fixture change.

## Matrix (`matrices/<name>.json`)

| Field | Meaning |
|---|---|
| `name` | `suppression`, `sql-rule`, `routing`, `capacity`. |
| `owner` | Owning feature and requirement. |
| `dimensions` | Map of dimension name to the list of allowed values. |
| `rows` | List of `{ values, expect, reason, openQuestion? }`. |

Rules: every combination of the dimensions has exactly one row; `values` names every dimension; `reason` is a code or sentence from the owning rule, never free text from a person; `openQuestion` is the register number when a boundary is undecided.

## KnownFailure (`known-failures.json`)

`id` (the check id), `ticket` (a reference, never a URL with a token), `owner`, `expires` (a date). A check listed here is reported as a known failure until `expires`; after that the coverage test fails.

## FailureReport (output of `tools/acceptance-report.mjs`)

For each failing check: `id`, `title`, `owner`, `expected`, `actual` (passed through the PHI guard so no matched content is printed), and the check's file. Written as `acceptance-report.txt` and `acceptance-results.json`, uploaded on failure.

## Relationships

`ManifestEntry.checks` point at ScenarioRun steps, CorpusSample files and Matrix names; `KnownFailure.id` points at one check; every FailureReport carries the `owner` of the failing check's manifest entry.
