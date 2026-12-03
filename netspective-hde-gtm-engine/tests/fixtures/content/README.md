# Content and communication fixtures (feature 009)

All data here is synthetic: organisations, people, hosts (`.example`) and addresses (`example.org` or `.example`).
No real person, organisation, patient or prospect appears.

- `orgs.json`: organisations with ICP key, fit, country, a hypothesis and approved signals.
- `contacts.json`: contacts with the state each must be in (unsubscribed, suppressed, refused, consented, personal
  address, erased, hard-bounced, complained, eligible) and the eligibility reason the rules must give.
- `claims.json`: approved claims with valid evidence, a withdrawn claim, a claim with expired evidence and an internal
  case-study claim.
- `personalisation-lines.json`: lines the personalisation rules must refuse (with the expected code) and lines they
  must allow. The corpus may only grow.
- `restricted-text.json`: the Scenario E restricted items and the finding each must produce.
- `message-cases.json`: message tricks the rendered-message checks must refuse, with the expected code.
- `model-outputs.json`: scripted fake-model outputs for the content assistant.
