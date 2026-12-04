-- Interim SQLite migration (ADR-015), feature 010. Inbound replies, their analyses and extracts, opt-out reviews,
-- and reply drafts with versions, approvals and sends.

CREATE TABLE inbound_reply (
  id                       TEXT PRIMARY KEY,
  webhook_event_id         TEXT NOT NULL UNIQUE REFERENCES webhook_event (id),
  message_id               TEXT REFERENCES message (id),
  account_id               TEXT REFERENCES account (id),
  contact_id               TEXT REFERENCES contact (id),
  match_method             TEXT NOT NULL CHECK (match_method IN ('thread','address','manual','none')),
  from_address             TEXT CHECK (from_address IS NULL OR length(from_address) <= 320),
  from_hash                TEXT NOT NULL,
  from_other_address       INTEGER NOT NULL CHECK (from_other_address IN (0,1)),
  subject                  TEXT CHECK (subject IS NULL OR length(subject) <= 300),
  -- The reply's own Message-ID header, for In-Reply-To and References when we answer it.
  message_id_header        TEXT CHECK (message_id_header IS NULL OR length(message_id_header) <= 998),
  new_text                 TEXT,
  full_text                TEXT,
  attachments              INTEGER NOT NULL CHECK (attachments >= 0),
  auto_submitted           INTEGER NOT NULL CHECK (auto_submitted IN (0,1)),
  hold                     TEXT NOT NULL CHECK (hold IN ('none','held_phi','oversized')),
  unsubscribe_rule         TEXT NOT NULL CHECK (unsubscribe_rule IN ('matched','not_matched')),
  unsubscribe_rule_id      TEXT,
  unsubscribe_rule_version TEXT NOT NULL,
  read_at                  TEXT,
  linked_by                TEXT,
  received_at              TEXT NOT NULL,
  body_removed_at          TEXT,
  -- A held reply keeps no text.
  CHECK (hold = 'none' OR (new_text IS NULL AND full_text IS NULL AND subject IS NULL)),
  CHECK ((match_method = 'none') = (message_id IS NULL))
);
CREATE INDEX inbound_reply_received ON inbound_reply (received_at);
CREATE INDEX inbound_reply_account ON inbound_reply (account_id, received_at);
CREATE TRIGGER inbound_reply_fixed BEFORE UPDATE OF id, webhook_event_id, from_hash, from_other_address, message_id_header, attachments,
  auto_submitted, hold, unsubscribe_rule, unsubscribe_rule_id, unsubscribe_rule_version, received_at ON inbound_reply
BEGIN SELECT RAISE(ABORT, 'what a reply was never changes'); END;
-- A match may be set by hand only while the reply is unmatched; text may only be removed.
CREATE TRIGGER inbound_reply_match_once BEFORE UPDATE OF message_id ON inbound_reply
WHEN OLD.message_id IS NOT NULL AND NEW.message_id IS NOT OLD.message_id
BEGIN SELECT RAISE(ABORT, 'a matched reply keeps its match'); END;
CREATE TRIGGER inbound_reply_text_removed_only BEFORE UPDATE OF new_text, full_text, subject, from_address ON inbound_reply
WHEN (NEW.new_text IS NOT NULL AND NEW.new_text IS NOT OLD.new_text)
  OR (NEW.full_text IS NOT NULL AND NEW.full_text IS NOT OLD.full_text)
  OR (NEW.subject IS NOT NULL AND NEW.subject IS NOT OLD.subject)
  OR (NEW.from_address IS NOT NULL AND NEW.from_address IS NOT OLD.from_address)
BEGIN SELECT RAISE(ABORT, 'reply text can only be removed'); END;
CREATE TRIGGER inbound_reply_no_delete BEFORE DELETE ON inbound_reply
BEGIN SELECT RAISE(ABORT, 'a reply cannot be deleted'); END;

CREATE TABLE reply_analysis (
  id                  TEXT PRIMARY KEY,
  reply_id            TEXT NOT NULL REFERENCES inbound_reply (id),
  source              TEXT NOT NULL CHECK (source IN ('assistant','operator')),
  category            TEXT NOT NULL CHECK (category IN ('interested','question','not_now','wrong_person',
                        'not_interested','unsubscribe_request','out_of_office','auto_reply','other')),
  confidence          TEXT CHECK (confidence IS NULL OR confidence IN ('low','medium','high')),
  rationale           TEXT CHECK (rationale IS NULL OR length(rationale) <= 300),
  injection_suspected INTEGER NOT NULL CHECK (injection_suspected IN (0,1)),
  ai_invocation_id    TEXT REFERENCES ai_invocation (id),
  model               TEXT,
  prompt_version      TEXT,
  dropped_extracts    INTEGER NOT NULL DEFAULT 0 CHECK (dropped_extracts >= 0),
  set_by              TEXT,
  created_at          TEXT NOT NULL,
  CHECK (source <> 'assistant' OR (ai_invocation_id IS NOT NULL AND model IS NOT NULL)),
  CHECK (source <> 'operator' OR set_by IS NOT NULL)
);
CREATE INDEX reply_analysis_reply ON reply_analysis (reply_id, created_at);
CREATE TRIGGER reply_analysis_no_update BEFORE UPDATE ON reply_analysis
BEGIN SELECT RAISE(ABORT, 'an analysis never changes'); END;
CREATE TRIGGER reply_analysis_no_delete BEFORE DELETE ON reply_analysis
BEGIN SELECT RAISE(ABORT, 'an analysis cannot be deleted'); END;

CREATE TABLE reply_extract (
  id             TEXT PRIMARY KEY,
  analysis_id    TEXT NOT NULL REFERENCES reply_analysis (id),
  reply_id       TEXT NOT NULL REFERENCES inbound_reply (id),
  kind           TEXT NOT NULL CHECK (kind IN ('problem','impact','owner','champion','economic_buyer','timing',
                   'funding','referral','next_step')),
  text           TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  quote          TEXT NOT NULL CHECK (length(quote) BETWEEN 1 AND 300),
  status         TEXT NOT NULL CHECK (status IN ('suggested','confirmed','rejected')),
  confirmed_text TEXT CHECK (confirmed_text IS NULL OR length(confirmed_text) <= 300),
  signal_id      TEXT REFERENCES signal (id),
  decided_by     TEXT,
  decided_at     TEXT,
  reason         TEXT CHECK (reason IS NULL OR length(reason) <= 300),
  CHECK (status <> 'confirmed' OR signal_id IS NOT NULL),
  CHECK ((status = 'suggested') = (decided_by IS NULL))
);
CREATE INDEX reply_extract_reply ON reply_extract (reply_id);
CREATE TRIGGER reply_extract_fixed BEFORE UPDATE OF id, analysis_id, reply_id, kind, text, quote ON reply_extract
BEGIN SELECT RAISE(ABORT, 'what an extract says never changes'); END;
CREATE TRIGGER reply_extract_decided_once BEFORE UPDATE ON reply_extract
WHEN OLD.status <> 'suggested' AND (NEW.status IS NOT OLD.status OR NEW.signal_id IS NOT OLD.signal_id
  OR NEW.decided_by IS NOT OLD.decided_by)
BEGIN SELECT RAISE(ABORT, 'an extract decision is final'); END;
CREATE TRIGGER reply_extract_no_delete BEFORE DELETE ON reply_extract
BEGIN SELECT RAISE(ABORT, 'an extract cannot be deleted'); END;

CREATE TABLE optout_review (
  id         TEXT PRIMARY KEY,
  reply_id   TEXT NOT NULL UNIQUE REFERENCES inbound_reply (id),
  status     TEXT NOT NULL CHECK (status IN ('pending','confirmed','dismissed')),
  decided_by TEXT,
  decided_at TEXT,
  CHECK ((status = 'pending') = (decided_by IS NULL))
);
CREATE TRIGGER optout_review_decided_once BEFORE UPDATE ON optout_review
WHEN OLD.status <> 'pending'
BEGIN SELECT RAISE(ABORT, 'an opt-out review decision is final'); END;
CREATE TRIGGER optout_review_no_delete BEFORE DELETE ON optout_review
BEGIN SELECT RAISE(ABORT, 'an opt-out review cannot be deleted'); END;

CREATE TABLE reply_draft (
  id                 TEXT PRIMARY KEY,
  reply_id           TEXT NOT NULL REFERENCES inbound_reply (id),
  current_version_no INTEGER NOT NULL CHECK (current_version_no >= 1),
  state              TEXT NOT NULL CHECK (state IN ('draft','blocked','approved','sending','sent','failed',
                       'unconfirmed','cancelled')),
  retry_after        TEXT,
  lock_no            INTEGER NOT NULL CHECK (lock_no >= 1),
  created_by         TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE UNIQUE INDEX reply_draft_open ON reply_draft (reply_id) WHERE state NOT IN ('sent','cancelled');
CREATE TRIGGER reply_draft_fixed BEFORE UPDATE OF id, reply_id, created_by, created_at ON reply_draft
BEGIN SELECT RAISE(ABORT, 'what a draft answers never changes'); END;
CREATE TRIGGER reply_draft_final BEFORE UPDATE ON reply_draft
WHEN OLD.state IN ('sent','cancelled','failed','unconfirmed')
BEGIN SELECT RAISE(ABORT, 'a finished draft is final'); END;
CREATE TRIGGER reply_draft_no_delete BEFORE DELETE ON reply_draft
BEGIN SELECT RAISE(ABORT, 'a draft cannot be deleted'); END;

CREATE TABLE reply_draft_version (
  id               TEXT PRIMARY KEY,
  draft_id         TEXT NOT NULL REFERENCES reply_draft (id),
  version_no       INTEGER NOT NULL CHECK (version_no >= 1),
  statements_json  TEXT NOT NULL CHECK (json_valid(statements_json)),
  text_hash        TEXT NOT NULL,
  findings_json    TEXT NOT NULL CHECK (json_valid(findings_json)),
  source           TEXT NOT NULL CHECK (source IN ('human','assistant')),
  ai_invocation_id TEXT REFERENCES ai_invocation (id),
  model            TEXT,
  created_by       TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  UNIQUE (draft_id, version_no),
  CHECK (source <> 'assistant' OR (ai_invocation_id IS NOT NULL AND model IS NOT NULL))
);
CREATE TRIGGER reply_draft_version_no_update BEFORE UPDATE ON reply_draft_version
BEGIN SELECT RAISE(ABORT, 'a draft version never changes'); END;
CREATE TRIGGER reply_draft_version_no_delete BEFORE DELETE ON reply_draft_version
BEGIN SELECT RAISE(ABORT, 'a draft version cannot be deleted'); END;

CREATE TABLE reply_approval (
  id          TEXT PRIMARY KEY,
  draft_id    TEXT NOT NULL REFERENCES reply_draft (id),
  version_no  INTEGER NOT NULL CHECK (version_no >= 1),
  text_hash   TEXT NOT NULL,
  approver_id TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  UNIQUE (draft_id, version_no)
);
CREATE TRIGGER reply_approval_no_update BEFORE UPDATE ON reply_approval
BEGIN SELECT RAISE(ABORT, 'an approval never changes'); END;
CREATE TRIGGER reply_approval_no_delete BEFORE DELETE ON reply_approval
BEGIN SELECT RAISE(ABORT, 'an approval cannot be deleted'); END;

CREATE TABLE reply_send (
  id                  TEXT PRIMARY KEY,
  draft_id            TEXT NOT NULL REFERENCES reply_draft (id),
  version_no          INTEGER NOT NULL CHECK (version_no >= 1),
  attempt_no          INTEGER NOT NULL CHECK (attempt_no >= 1),
  outcome             TEXT NOT NULL CHECK (outcome IN ('sent','retryable','permanent','ambiguous')),
  provider            TEXT NOT NULL,
  provider_message_id TEXT,
  thread_ref          TEXT,
  error_code          TEXT,
  started_at          TEXT NOT NULL,
  finished_at         TEXT NOT NULL,
  UNIQUE (draft_id, version_no, attempt_no)
);
CREATE TRIGGER reply_send_no_update BEFORE UPDATE ON reply_send
BEGIN SELECT RAISE(ABORT, 'a send attempt never changes'); END;
CREATE TRIGGER reply_send_no_delete BEFORE DELETE ON reply_send
BEGIN SELECT RAISE(ABORT, 'a send attempt cannot be deleted'); END;
