-- Interim SQLite migration (ADR-015), feature 009 (ADR-023). Campaigns, recipients with their stored reason
-- and eligibility, rendered messages and the approval records that cover exact message versions. A message
-- stores the recipient by id; no email address is copied here.

CREATE TABLE campaign (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL CHECK (length(name) >= 1 AND length(name) <= 120),
  icp_key               TEXT NOT NULL,
  offer_id              TEXT NOT NULL REFERENCES engagement_offer (id),
  asset_id              TEXT NOT NULL REFERENCES content_asset (id),
  content_version_no    INTEGER NOT NULL CHECK (content_version_no >= 1),
  hypothesis_id         TEXT,
  kind                  TEXT NOT NULL CHECK (kind IN ('first_time','repeat')),
  approval_reasons_json TEXT NOT NULL CHECK (json_valid(approval_reasons_json)),
  state                 TEXT NOT NULL CHECK (state IN ('draft','awaiting_approval','approved','sending','completed','cancelled')),
  lock_no               INTEGER NOT NULL CHECK (lock_no >= 1),
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE TRIGGER campaign_fixed BEFORE UPDATE OF id, icp_key, offer_id, asset_id, content_version_no, kind,
  created_by, created_at ON campaign
BEGIN SELECT RAISE(ABORT, 'what a campaign sends never changes'); END;
CREATE TRIGGER campaign_final BEFORE UPDATE ON campaign
WHEN OLD.state IN ('completed','cancelled')
BEGIN SELECT RAISE(ABORT, 'a finished campaign is final'); END;
CREATE TRIGGER campaign_no_delete BEFORE DELETE ON campaign
BEGIN SELECT RAISE(ABORT, 'a campaign cannot be deleted'); END;

CREATE TABLE campaign_history (
  id          TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaign (id),
  from_state  TEXT,
  to_state    TEXT NOT NULL,
  reason      TEXT CHECK (reason IS NULL OR (length(reason) >= 3 AND length(reason) <= 300)),
  changed_by  TEXT NOT NULL,
  changed_at  TEXT NOT NULL
);
CREATE TRIGGER campaign_history_no_update BEFORE UPDATE ON campaign_history
BEGIN SELECT RAISE(ABORT, 'history never changes'); END;
CREATE TRIGGER campaign_history_no_delete BEFORE DELETE ON campaign_history
BEGIN SELECT RAISE(ABORT, 'history cannot be deleted'); END;

CREATE TABLE campaign_recipient (
  id                         TEXT PRIMARY KEY,
  campaign_id                TEXT NOT NULL REFERENCES campaign (id),
  account_id                 TEXT NOT NULL REFERENCES account (id),
  contact_id                 TEXT NOT NULL REFERENCES contact (id),
  state                      TEXT NOT NULL CHECK (state IN ('included','excluded','skipped','sent','failed','unconfirmed')),
  rationale_json             TEXT NOT NULL CHECK (json_valid(rationale_json)),
  rationale_rule_version     TEXT NOT NULL,
  eligibility_snapshot_json  TEXT NOT NULL CHECK (json_valid(eligibility_snapshot_json)),
  eligibility_rule_version   TEXT NOT NULL,
  exclusion_codes_json       TEXT NOT NULL CHECK (json_valid(exclusion_codes_json)),
  uses_uncertain_hypothesis  INTEGER NOT NULL CHECK (uses_uncertain_hypothesis IN (0,1)),
  removed_at                 TEXT,
  created_by                 TEXT NOT NULL,
  created_at                 TEXT NOT NULL,
  UNIQUE (campaign_id, contact_id)
);
CREATE TRIGGER campaign_recipient_fixed BEFORE UPDATE OF id, campaign_id, account_id, contact_id,
  rationale_json, rationale_rule_version, uses_uncertain_hypothesis, created_by, created_at ON campaign_recipient
BEGIN SELECT RAISE(ABORT, 'a recipient and their reason never change'); END;
CREATE TRIGGER campaign_recipient_no_delete BEFORE DELETE ON campaign_recipient
BEGIN SELECT RAISE(ABORT, 'a recipient cannot be deleted'); END;

CREATE TABLE eligibility_check (
  id                    TEXT PRIMARY KEY,
  campaign_recipient_id TEXT NOT NULL REFERENCES campaign_recipient (id),
  phase                 TEXT NOT NULL CHECK (phase IN ('build','send')),
  eligible              INTEGER NOT NULL CHECK (eligible IN (0,1)),
  reasons_json          TEXT NOT NULL CHECK (json_valid(reasons_json)),
  checks_json           TEXT NOT NULL CHECK (json_valid(checks_json)),
  rule_version          TEXT NOT NULL,
  checked_at            TEXT NOT NULL
);
CREATE INDEX eligibility_check_recipient ON eligibility_check (campaign_recipient_id, checked_at);
CREATE TRIGGER eligibility_check_no_update BEFORE UPDATE ON eligibility_check
BEGIN SELECT RAISE(ABORT, 'an eligibility check never changes'); END;
CREATE TRIGGER eligibility_check_no_delete BEFORE DELETE ON eligibility_check
BEGIN SELECT RAISE(ABORT, 'an eligibility check cannot be deleted'); END;

CREATE TABLE message (
  id                    TEXT PRIMARY KEY,
  campaign_recipient_id TEXT NOT NULL REFERENCES campaign_recipient (id),
  message_version       INTEGER NOT NULL CHECK (message_version >= 1),
  content_asset_id      TEXT NOT NULL REFERENCES content_asset (id),
  content_version_no    INTEGER NOT NULL CHECK (content_version_no >= 1),
  sender_identity_id    TEXT NOT NULL,
  subject               TEXT NOT NULL CHECK (length(subject) >= 1 AND length(subject) <= 200),
  html                  TEXT NOT NULL,
  text                  TEXT NOT NULL,
  personal_json         TEXT NOT NULL CHECK (json_valid(personal_json)),
  headers_json          TEXT NOT NULL CHECK (json_valid(headers_json)),
  text_hash             TEXT NOT NULL,
  findings_json         TEXT NOT NULL CHECK (json_valid(findings_json)),
  approval_reasons_json TEXT NOT NULL CHECK (json_valid(approval_reasons_json)),
  author_id             TEXT NOT NULL,
  state                 TEXT NOT NULL CHECK (state IN ('draft','blocked','awaiting_approval','approved','queued','sending','sent','skipped','failed','unconfirmed','superseded')),
  skip_code             TEXT,
  provider              TEXT,
  provider_message_id   TEXT,
  attempts              INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  retry_after           TEXT,
  queued_at             TEXT,
  sent_at               TEXT,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (campaign_recipient_id, message_version)
);
CREATE UNIQUE INDEX message_provider_id ON message (provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;
CREATE INDEX message_state ON message (state, retry_after);
CREATE TRIGGER message_fixed BEFORE UPDATE OF id, campaign_recipient_id, message_version, content_asset_id,
  content_version_no, sender_identity_id, subject, html, text, personal_json, headers_json, text_hash,
  findings_json, approval_reasons_json, author_id, created_by, created_at ON message
BEGIN SELECT RAISE(ABORT, 'a message version never changes; create a new version'); END;
CREATE TRIGGER message_no_delete BEFORE DELETE ON message
BEGIN SELECT RAISE(ABORT, 'a message cannot be deleted'); END;

CREATE TABLE message_approval (
  id                 TEXT PRIMARY KEY,
  campaign_id        TEXT NOT NULL REFERENCES campaign (id),
  decision           TEXT NOT NULL CHECK (decision IN ('approve','reject')),
  approver_id        TEXT NOT NULL,
  author_id          TEXT NOT NULL,
  reasons_json       TEXT NOT NULL CHECK (json_valid(reasons_json)),
  rule_version       TEXT NOT NULL,
  content_asset_id   TEXT NOT NULL,
  content_version_no INTEGER NOT NULL,
  claims_json        TEXT NOT NULL CHECK (json_valid(claims_json)),
  reason             TEXT CHECK (reason IS NULL OR (length(reason) >= 3 AND length(reason) <= 300)),
  decided_at         TEXT NOT NULL,
  CHECK (approver_id <> author_id),
  CHECK (decision <> 'reject' OR reason IS NOT NULL)
);
CREATE TRIGGER message_approval_no_update BEFORE UPDATE ON message_approval
BEGIN SELECT RAISE(ABORT, 'an approval never changes'); END;
CREATE TRIGGER message_approval_no_delete BEFORE DELETE ON message_approval
BEGIN SELECT RAISE(ABORT, 'an approval cannot be deleted'); END;

CREATE TABLE message_approval_message (
  approval_id TEXT NOT NULL REFERENCES message_approval (id),
  message_id  TEXT NOT NULL REFERENCES message (id),
  text_hash   TEXT NOT NULL,
  PRIMARY KEY (approval_id, message_id)
);
CREATE INDEX message_approval_message_message ON message_approval_message (message_id);
CREATE TRIGGER message_approval_message_no_update BEFORE UPDATE ON message_approval_message
BEGIN SELECT RAISE(ABORT, 'an approval link never changes'); END;
CREATE TRIGGER message_approval_message_no_delete BEFORE DELETE ON message_approval_message
BEGIN SELECT RAISE(ABORT, 'an approval link cannot be deleted'); END;
