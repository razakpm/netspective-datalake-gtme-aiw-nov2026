# Quickstart: Content and Communication

A run-and-validate guide. It contains no implementation code. Details live in [contracts/content.openapi.yaml](contracts/content.openapi.yaml), [data-model.md](data-model.md) and [research.md](research.md).

## Prerequisites

- Features 001 to 008 running locally (interim SQLite, ADR-015), branch `009-content-communication`, migrations `0027` to `0029` applied.
- Seeded users: an operator (`gtm_operator`: edit content, build and send campaigns), a service lead (`sales_service_lead`: the same plus sender settings), a campaign approver (`campaign_approver`: approve content, campaigns and policy), an administrator, and a reader (`read_only_executive`).
- Synthetic fixtures from `tests/fixtures/content/`: `northvale-hie` (a validated onboarding-friction hypothesis, strong ICP1 fit, country US), `riverbend-health` (a validated stalled-pilot hypothesis, ICP2), `lakeshore-hie` (an untested hypothesis), an organisation with no recorded country, an excluded-ICP organisation (`helixbio`), the contacts `pat.unsubscribed@example.org` (unsubscribed), a suppressed contact, a personal-email contact and an erased contact, approved and withdrawn claims, one internal case-study claim, and a corpus of personalisation lines.
- Fake providers: the fake email provider (in-memory) and the fake model with scripted outputs (`CONTENT_AI=on` for the assistant steps). `EMAIL_SEND_ENABLED=true` with the fake for the send steps. Nothing is ever sent to a real address.

## Validation scenarios

| # | Scenario | How to run | Expected outcome | Spec |
|---|----------|------------|------------------|------|
| V1 | Opportunity from a validated problem | Create an opportunity for ICP1, the Integration lead persona and Offer 1 from the `northvale-hie` hypothesis | Created with the hypothesis and its supporting and contradicting evidence; nothing sent | FR-001 |
| V2 | Untested, rejected or stale source | Create from `lakeshore-hie`'s untested hypothesis, a rejected one, a stale one, pending signals and two signals only | Each refused with the reason | FR-001 |
| V3 | ICP and offer limits | Create for `helixbio`'s excluded ICP; choose an inactive offer; choose an offer with exhausted capacity | Refused or flagged with the catalogue's alternative | FR-001, FR-003 |
| V4 | Themes and status | Start from a theme with no source; move status through to retired | The theme alone is refused; each move is recorded with who and why; retired is final | FR-002, FR-004 |
| V5 | Content by hand | Write core, persona and account statements picking approved claims for the facts | Saved as version 1; the checks run; each fact shows its claim | FR-005, FR-006 |
| V6 | Scenario E | Draft text with "AI-ready", an SLA, SOC 2 and a case-study figure | Each flagged with its rule and a removal suggested; review cannot approve; an approved claim with evidence clears only its own statement | FR-006, FR-007, SC-001 |
| V7 | Claim lapses | Approve a version, then withdraw a claim it relies on | The version shows approval lapsed; a campaign using it cannot send | FR-008 |
| V8 | Structure | Remove the substantive statements; name an inactive offer in the CTA | Refused with the finding | FR-009, FR-003 |
| V9 | Assistant draft | Request a draft for the `northvale-hie` opportunity | Three parts with claim links, unsupported statements flagged, versions and `needs review`; it cannot approve | FR-010 |
| V10 | Assistant misbehaves | Script a draft that invents a claim id, states a restricted claim as approved, or includes patient-like text; script invalid output | Rejected or flagged; nothing approved; the operator is told | FR-010, FR-012 |
| V11 | Assistant off | Switch it off, set the cap to zero | A notice each time; hand-writing and every check still work | FR-011 |
| V12 | Tracked behaviour | Check the corpus lines such as "we noticed you visited", "I saw you opened", "since you looked at" and rewordings | Every one refused with a neutral alternative suggested | FR-013, SC-006 |
| V13 | Private inference | "your team is struggling", "you probably have budget", "your intent score", a hypothesis stated as fact | Refused; the hypothesis passes only as a question | FR-013, FR-014 |
| V14 | Allowed personalisation | A role line, a public fact with a source, the recipient's own words, a thanks for a request they made | Passes; the inputs are stored with each line; a line with no allowed input is blocking | FR-013, FR-014 |
| V15 | Build a campaign | Build for ICP1, Offer 1, the approved version, adding contacts of `northvale-hie` | Each recipient has why this person, why this offer, why now and what would change it, with evidence; the kind is first-time | FR-015, FR-016 |
| V16 | No evidence | Add a contact with no supporting evidence, or whose routing result is another offer | Refused; an uncertain hypothesis is allowed only and flagged | FR-015 |
| V17 | Snapshot is stable | Change the hypothesis after building | The recipient's stored reason does not change | FR-015 |
| V18 | Capacity | Build for an offer with exhausted capacity | Blocked with the alternative | FR-017 |
| V19 | Scenario F | Add `pat.unsubscribed@example.org` | Excluded as `unsubscribed` with the rule version; a scripted assistant recommendation to include them changes nothing | FR-018, FR-020, SC-002 |
| V20 | Every reason | Add a suppressed contact, a suppressed account, a refusal, an excluded ICP, a personal email, an erased contact, a hard bounce, a complaint, a country not covered and an unknown country | Each excluded with its reason; table tests cover the combinations and the order | FR-018, SC-007 |
| V21 | Permission rule | A contact with a recorded source and no refusal; one with a recorded refusal; one with consent for the topic | Eligible; excluded; eligible | FR-018 |
| V22 | Send-time check | Approve and queue, then unsubscribe one recipient | That recipient is skipped with the reason and nothing is sent to them; the check row is stored | FR-019, SC-007 |
| V23 | No approval, no send | Queue a first-time campaign with no approval record | Refused; no provider call | FR-021, SC-003 |
| V24 | Author is not approver | The author approves; a different approver approves | Refused with `approver_is_author`; allowed | FR-022 |
| V25 | The approval record | Approve with a case-study claim and an uncertain hypothesis | The record names approver, time, content version, claims, messages and reasons; it cannot be altered | FR-023 |
| V26 | A change voids it | Edit a personal line, the content, the sender identity or the recipients after approval | The changed message needs a new approval; a new message version exists | FR-024, SC-003 |
| V27 | Rejection | Reject without, then with a reason | Refused; then the campaign returns to draft with the history kept | FR-023 |
| V28 | Automated actors | An AI and a system actor try to approve, queue and send | Refused and audited | FR-022 |
| V29 | Send once | Send an approved message; deliver the same job twice; retry after a timeout | One provider call; the stored result is returned | FR-027, SC-004 |
| V30 | Retries | A temporary error, a permanent error, an ambiguous error | Retried with backoff and a cap; recorded and not retried; recorded as unconfirmed and not retried | FR-027 |
| V31 | Rate limits | Queue more than the limits allow | The rest wait; none dropped; none faster than the limit | FR-028 |
| V32 | Bounces and complaints | Record a hard bounce, a soft bounce and a complaint | Hard bounce and complaint suppress at once; a soft bounce does not; a repeated provider event id is ignored | FR-029 |
| V33 | Cannot send | Sending off; provider unavailable; sender identity unverified | Nothing sent; the campaign stays approved and waiting; the operator is told | FR-026 |
| V34 | Footer and headers | Render a message | Postal address, visible unsubscribe link and the one-click headers are in both HTML and text; a message missing any cannot be queued | FR-031, SC-005 |
| V35 | Unsubscribe | Follow the link; post the one-click request; repeat; use a tampered or unknown token | Suppressed at once with a confirmation; repeat harmless; a bad token gets the generic answer | FR-032 |
| V36 | Queued then unsubscribed | Unsubscribe after queue, before send | The message is skipped | FR-032, SC-008 |
| V37 | Evasion and identity | Hidden text, a cloaked link, a fake "Re:" subject, a forged from-name or domain, a different reply-to | Each refused with its code | FR-033 |
| V38 | Sender identity and policy | Save an identity, verify it, propose and approve a policy as two different people | Only a verified identity sends; the proposer cannot approve; version 1 covers US | FR-026, FR-034 |
| V39 | Audit and events | Run every write operation, successful and refused | One audit record each way with no body, subject or address; the six events carry identifiers only | FR-035, FR-037, SC-009 |
| V40 | Permissions and locks | Each role tries each operation; save with a stale lock | Reads allowed to readers; each write refused without its right; a stale save refused | FR-036, FR-038 |
| V41 | Free text | Patient-like text or a price in content, a personal line, a reason | Refused and audited | FR-012, FR-039 |
| V42 | Provider swap | Run the send, retry, idempotency and unsubscribe tests against the fake and the SES adapter (recorded requests) | The same tests pass; no content, campaign or approval code differs | FR-025, SC-011 |
| V43 | The approval screen | Open the approval queue for a campaign | The reasons, claim highlights, recipients and exclusions, the author and approver, readable in under two minutes | SC-010 |

## Commands

- Unit, integration and contract tests: the same `pnpm test`, `pnpm test:integration`, `pnpm test:contracts` as earlier features (the contract test checks that every operation in the OpenAPI file has a test).
- Screens: `pnpm --filter web test`; the browser test runs on request (`pnpm test:e2e`).
- Local mail: start Mailpit and set `EMAIL_PROVIDER=mailpit` and `MAILPIT_URL`; the real SES adapter is never used in tests or development.
- Configuration to try the assistant: `CONTENT_AI=on` with the fake model; see [research.md](research.md) R-21 for every setting.

## Done when

V1 to V43 pass; every write operation has an audit test; the OpenAPI contract test passes; coverage on `packages/domain` stays above 80%; `pnpm lint`, `typecheck`, `format`, `build` pass.
