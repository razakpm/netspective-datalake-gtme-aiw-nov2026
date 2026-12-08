# Contract: Acceptance suite files and commands

This feature exposes no API. Its interfaces are the commands, the CI check and the file formats below.

## Commands

| Command | Does |
|---|---|
| `pnpm test:acceptance` | Runs the `acceptance` Vitest project, shuffled, and writes `acceptance-results.json`. |
| `pnpm acceptance:report` | Reads `acceptance-results.json` and prints the failure report. |

## CI

- A job `acceptance` in `.github/workflows/ci.yml`, with the other jobs' working directory, Node and pnpm setup and `pnpm install --frozen-lockfile`. It runs `pnpm test:acceptance`; on failure it runs `pnpm acceptance:report` and uploads `acceptance-results.json`, `acceptance-report.txt` and any browser traces as an artifact.
- It runs on pull requests and on pushes to `main`, and is a required check. The job's time is compared with the 15-minute budget in the run summary.

## File formats (JSON Schema in `tests/acceptance/support/schemas.ts`, validated by a test)

### `manifest.json`

```json
{ "entries": [ { "id": "phi.guard", "owner": { "feature": "001", "requirement": "FR-0xx" },
  "kind": "corpus", "checks": ["guardrails/phi-corpus"] } ] }
```

`kind: "none"` is allowed and is listed in the coverage report as unchecked; it is never silent.

### `matrices/<name>.json`

```json
{ "name": "capacity", "owner": { "feature": "005", "requirement": "FR-0xx" },
  "dimensions": { "limit": ["none", "0", "3"], "usage": ["below", "at", "above"] },
  "rows": [ { "values": { "limit": "3", "usage": "at" }, "expect": "full", "reason": "capacity_reached" } ] }
```

The completeness test fails for a missing or duplicated combination and for a row naming an unknown dimension or value.

### `known-failures.json`

```json
{ "failures": [ { "id": "scenarios/G.03", "ticket": "BUG-123", "owner": { "feature": "006", "requirement": "FR-0xx" }, "expires": "2027-01-15" } ] }
```

## Naming

Every `describe` and `it` begins with its owner tag, `[feature requirement]`, e.g. `[008 FR-020] scoping is offered only when the SQL rule is met`, so a failure line is enough to open the owning spec.

## Guarantees the setup file provides to every test

- Network calls (`fetch`, `http`, `net`) throw a named error.
- The fake email provider's sent list and the fake model's received-prohibited list are checked empty at the end of each scenario.
- A fake provider asked for an unscripted call throws.
- The fixture clock is the only source of business time.
