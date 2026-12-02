# Qualification fixtures (feature 008)

Synthetic only: no real person, organisation, contact, credential or patient data. Hosts use `.example`.

- `wording-cases.json`: text a qualification or scope request may and may not state (price, staffing, service
  level, warranty, guarantee) and environment descriptions that are and are not accepted.
- `evaluation-cases.json`: the facts of `metro-health-partners` (confirmed problem, no economic buyer) and
  `coastal-hie` (strong problem, confirmed funding path, named economic buyer on a buyer-side statement).
- `notes/`: pasted-notes fixtures for the assistant: a call note, a prompt-injection note and a note with
  patient-like text (to prove it is refused before any model is called).
