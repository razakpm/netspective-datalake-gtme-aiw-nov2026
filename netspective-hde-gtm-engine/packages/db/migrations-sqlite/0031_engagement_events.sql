-- Interim SQLite migration (ADR-015), feature 010. One engagement history, the projector's cursor, the thread
-- reference of each sent message, and `reply` as an opt-out source.

CREATE TABLE engagement_event (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES account (id),
  contact_id      TEXT REFERENCES contact (id),
  category        TEXT NOT NULL CHECK (category IN ('external_signal','first_party_digital',
                    'human_confirmed_discovery','internal_delivery_capacity')),
  kind            TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  strength        INTEGER NOT NULL CHECK (strength BETWEEN 0 AND 100),
  reliable        INTEGER NOT NULL CHECK (reliable IN (0,1)),
  weights_version TEXT NOT NULL,
  source_type     TEXT NOT NULL CHECK (source_type IN ('outbox','webhook','reply')),
  source_ref      TEXT NOT NULL,
  occurred_at     TEXT NOT NULL,
  recorded_at     TEXT NOT NULL,
  UNIQUE (source_type, source_ref, kind)
);
CREATE INDEX engagement_event_account ON engagement_event (account_id, occurred_at);
CREATE INDEX engagement_event_contact ON engagement_event (contact_id, occurred_at);
CREATE TRIGGER engagement_event_no_update BEFORE UPDATE ON engagement_event
BEGIN SELECT RAISE(ABORT, 'an engagement event never changes'); END;
CREATE TRIGGER engagement_event_no_delete BEFORE DELETE ON engagement_event
BEGIN SELECT RAISE(ABORT, 'an engagement event cannot be deleted'); END;

CREATE TABLE engagement_projection_cursor (
  name             TEXT PRIMARY KEY,
  last_occurred_at TEXT NOT NULL,
  last_event_id    TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

ALTER TABLE message ADD COLUMN thread_ref TEXT;
CREATE INDEX message_thread_ref ON message (thread_ref);
CREATE TRIGGER message_thread_ref_once BEFORE UPDATE OF thread_ref ON message
WHEN OLD.thread_ref IS NOT NULL AND NEW.thread_ref IS NOT OLD.thread_ref
BEGIN SELECT RAISE(ABORT, 'a thread reference is set once'); END;

-- Widen email_optout.source to `reply` (SQLite cannot alter a CHECK): rebuild, copy every row, restore indexes
-- and triggers. `contact_id` becomes optional: a reply from an address that is not a contact still suppresses it.
DROP TRIGGER email_optout_no_update;
DROP TRIGGER email_optout_no_delete;
CREATE TABLE email_optout_new (
  id          TEXT PRIMARY KEY,
  contact_id  TEXT REFERENCES contact (id),
  email_hash  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('unsubscribe','hard_bounce','complaint')),
  source      TEXT NOT NULL CHECK (source IN ('link','one_click','provider_event','reply')),
  message_id  TEXT REFERENCES message (id),
  recorded_at TEXT NOT NULL
);
INSERT INTO email_optout_new (id, contact_id, email_hash, kind, source, message_id, recorded_at)
  SELECT id, contact_id, email_hash, kind, source, message_id, recorded_at FROM email_optout;
DROP TABLE email_optout;
ALTER TABLE email_optout_new RENAME TO email_optout;
CREATE INDEX email_optout_contact ON email_optout (contact_id);
CREATE INDEX email_optout_hash ON email_optout (email_hash);
CREATE TRIGGER email_optout_no_update BEFORE UPDATE ON email_optout
BEGIN SELECT RAISE(ABORT, 'an opt-out never changes'); END;
CREATE TRIGGER email_optout_no_delete BEFORE DELETE ON email_optout
BEGIN SELECT RAISE(ABORT, 'an opt-out cannot be deleted'); END;
