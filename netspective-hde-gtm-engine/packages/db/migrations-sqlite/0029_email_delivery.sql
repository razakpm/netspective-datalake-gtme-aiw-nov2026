-- Interim SQLite migration (ADR-015), feature 009 (ADR-023). Send attempts, delivery events, unsubscribe
-- tokens (hashes only), opt-outs, the sender identity and the email-compliance policy. No credential or
-- secret is stored; the token itself is never stored.

CREATE TABLE send_attempt (
  id                  TEXT PRIMARY KEY,
  message_id          TEXT NOT NULL REFERENCES message (id),
  attempt_no          INTEGER NOT NULL CHECK (attempt_no >= 1),
  outcome             TEXT NOT NULL CHECK (outcome IN ('sent','retryable','permanent','ambiguous')),
  provider            TEXT NOT NULL,
  recipient_domain    TEXT NOT NULL,
  provider_message_id TEXT,
  error_code          TEXT,
  started_at          TEXT NOT NULL,
  finished_at         TEXT NOT NULL,
  UNIQUE (message_id, attempt_no)
);
CREATE INDEX send_attempt_time ON send_attempt (started_at);
CREATE TRIGGER send_attempt_no_update BEFORE UPDATE ON send_attempt
BEGIN SELECT RAISE(ABORT, 'an attempt never changes'); END;
CREATE TRIGGER send_attempt_no_delete BEFORE DELETE ON send_attempt
BEGIN SELECT RAISE(ABORT, 'an attempt cannot be deleted'); END;

CREATE TABLE delivery_event (
  id                TEXT PRIMARY KEY,
  message_id        TEXT NOT NULL REFERENCES message (id),
  provider          TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('delivered','deferred','bounced_hard','bounced_soft','complained','rejected')),
  code              TEXT,
  occurred_at       TEXT NOT NULL,
  recorded_at       TEXT NOT NULL,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX delivery_event_message ON delivery_event (message_id, occurred_at);
CREATE TRIGGER delivery_event_no_update BEFORE UPDATE ON delivery_event
BEGIN SELECT RAISE(ABORT, 'a delivery event never changes'); END;
CREATE TRIGGER delivery_event_no_delete BEFORE DELETE ON delivery_event
BEGIN SELECT RAISE(ABORT, 'a delivery event cannot be deleted'); END;

CREATE TABLE unsubscribe_token (
  id                    TEXT PRIMARY KEY,
  campaign_recipient_id TEXT NOT NULL UNIQUE REFERENCES campaign_recipient (id),
  token_hash            TEXT NOT NULL UNIQUE,
  issued_at             TEXT NOT NULL,
  used_at               TEXT,
  used_via              TEXT CHECK (used_via IS NULL OR used_via IN ('link','one_click')),
  CHECK ((used_at IS NULL) = (used_via IS NULL))
);
CREATE TRIGGER unsubscribe_token_fixed BEFORE UPDATE OF id, campaign_recipient_id, token_hash, issued_at
  ON unsubscribe_token
BEGIN SELECT RAISE(ABORT, 'a token never changes'); END;
CREATE TRIGGER unsubscribe_token_used_once BEFORE UPDATE OF used_at, used_via ON unsubscribe_token
WHEN OLD.used_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'a token is used once'); END;
CREATE TRIGGER unsubscribe_token_no_delete BEFORE DELETE ON unsubscribe_token
BEGIN SELECT RAISE(ABORT, 'a token cannot be deleted'); END;

CREATE TABLE email_optout (
  id          TEXT PRIMARY KEY,
  contact_id  TEXT NOT NULL REFERENCES contact (id),
  email_hash  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('unsubscribe','hard_bounce','complaint')),
  source      TEXT NOT NULL CHECK (source IN ('link','one_click','provider_event')),
  message_id  TEXT REFERENCES message (id),
  recorded_at TEXT NOT NULL
);
CREATE INDEX email_optout_contact ON email_optout (contact_id);
CREATE INDEX email_optout_hash ON email_optout (email_hash);
CREATE TRIGGER email_optout_no_update BEFORE UPDATE ON email_optout
BEGIN SELECT RAISE(ABORT, 'an opt-out never changes'); END;
CREATE TRIGGER email_optout_no_delete BEFORE DELETE ON email_optout
BEGIN SELECT RAISE(ABORT, 'an opt-out cannot be deleted'); END;

CREATE TABLE sender_identity (
  id                TEXT PRIMARY KEY,
  version_no        INTEGER NOT NULL UNIQUE CHECK (version_no >= 1),
  from_name         TEXT NOT NULL CHECK (length(from_name) >= 1 AND length(from_name) <= 120),
  sending_subdomain TEXT NOT NULL,
  reply_to          TEXT NOT NULL,
  postal_address    TEXT NOT NULL CHECK (length(postal_address) >= 1 AND length(postal_address) <= 300),
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL
);
CREATE TRIGGER sender_identity_no_update BEFORE UPDATE ON sender_identity
BEGIN SELECT RAISE(ABORT, 'an identity version never changes'); END;
CREATE TRIGGER sender_identity_no_delete BEFORE DELETE ON sender_identity
BEGIN SELECT RAISE(ABORT, 'an identity version cannot be deleted'); END;

CREATE TABLE sender_identity_check (
  id            TEXT PRIMARY KEY,
  identity_id   TEXT NOT NULL REFERENCES sender_identity (id),
  verified      INTEGER NOT NULL CHECK (verified IN (0,1)),
  dkim_verified INTEGER NOT NULL CHECK (dkim_verified IN (0,1)),
  provider      TEXT NOT NULL,
  checked_by    TEXT NOT NULL,
  checked_at    TEXT NOT NULL
);
CREATE TRIGGER sender_identity_check_no_update BEFORE UPDATE ON sender_identity_check
BEGIN SELECT RAISE(ABORT, 'a check never changes'); END;
CREATE TRIGGER sender_identity_check_no_delete BEFORE DELETE ON sender_identity_check
BEGIN SELECT RAISE(ABORT, 'a check cannot be deleted'); END;

CREATE TABLE email_compliance_policy (
  id                         TEXT PRIMARY KEY,
  version_no                 INTEGER NOT NULL UNIQUE CHECK (version_no >= 1),
  covered_jurisdictions_json TEXT NOT NULL CHECK (json_valid(covered_jurisdictions_json)),
  rules_json                 TEXT NOT NULL CHECK (json_valid(rules_json)),
  rationale                  TEXT NOT NULL CHECK (length(rationale) >= 10 AND length(rationale) <= 500),
  status                     TEXT NOT NULL CHECK (status IN ('proposed','approved')),
  proposed_by                TEXT NOT NULL,
  proposed_at                TEXT NOT NULL,
  approved_by                TEXT,
  approved_at                TEXT,
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approved_by <> proposed_by)),
  CHECK (status <> 'proposed' OR (approved_by IS NULL AND approved_at IS NULL))
);
CREATE TRIGGER email_compliance_policy_identity BEFORE UPDATE OF id, version_no,
  covered_jurisdictions_json, rules_json, rationale, proposed_by, proposed_at ON email_compliance_policy
BEGIN SELECT RAISE(ABORT, 'a policy version never changes'); END;
CREATE TRIGGER email_compliance_policy_approved BEFORE UPDATE ON email_compliance_policy
WHEN OLD.status = 'approved'
BEGIN SELECT RAISE(ABORT, 'an approved policy version never changes'); END;
CREATE TRIGGER email_compliance_policy_no_delete BEFORE DELETE ON email_compliance_policy
BEGIN SELECT RAISE(ABORT, 'a policy version cannot be deleted'); END;

-- Version 1 is the baseline hypothesis: US commercial-email rules (open question #57).
INSERT INTO email_compliance_policy (id, version_no, covered_jurisdictions_json, rules_json, rationale,
  status, proposed_by, proposed_at, approved_by, approved_at)
VALUES ('email-policy-v1', 1, '["US"]',
  '{"postalAddress":true,"unsubscribeLink":true,"oneClickHeaders":true,"honestIdentity":true,"maxLinks":5}',
  'baseline hypothesis: US commercial-email rules', 'approved', 'system', '2026-12-03T00:00:00.000Z',
  'system:seed', '2026-12-03T00:00:00.000Z');
