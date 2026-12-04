# Feature 011 fixtures (synthetic only)

- `states.json`: one typed `IntentState` (see `packages/domain/src/intent/state.ts`) per synthetic account of
  `docs/context/04-acceptance-scenarios.md`, plus rule-specific variants: Scenario G (Offer 6 full), an offer
  with no capacity limit, a suppressed contact, an unknown ICP fit, a low band with an eligible ICP 1, SQL met
  and not met, a recent rejection, an account fitting both ICPs, a medtech account with its ICP on hold, a
  contradictory signal, a workshop no-show and a pending opt-out. Identifiers are invented codes; nothing names a
  real organisation or person.
- `model-outputs.json`: scripted outputs for the fake model: a valid choice, an action outside the allowed set,
  an unknown evidence reference, an unknown target, a restricted phrase, patient-like text (invented digits),
  an invalid shape and too many alternatives.
