# Reply and engagement fixtures (feature 010)

All data here is synthetic: people, organisations, hosts (`.example`), addresses (`example.org` or `.example`), AWS
account numbers (`000000000000`) and messages. No real reply, mailbox, provider secret or certificate is used.

- `mime/*.eml`: inbound replies for the MIME reader, new-text extraction, matching and the guard. `<THREAD_REF>` is
  replaced by the `thread_ref` of a sent message in the test.
- `unsubscribe-corpus.json`: at least 40 opt-out phrasings that must match and at least 30 look-alikes that must not
  (spec SC-004). May only grow.
- `ses-events/*.json`: SES event-publishing records; `$PROVIDER_MESSAGE_ID` is replaced by a sent message's id.
- `sns/*.json`: SNS envelopes; `$MESSAGE`, `$TIMESTAMP`, `$SNS_MESSAGE_ID` and `$SIGNATURE` are filled in and signed by
  the test with a key it generates; the certificate URL is served by the fake certificate fetcher.
- `model-outputs.json`: scripted Reply Agent outputs (one per category, bad extracts, an injection, an invalid shape, drafts).
- `history.json`: the expected engagement timeline for `northvale-hie`.
