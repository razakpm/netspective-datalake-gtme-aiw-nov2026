-- Interim SQLite migration (ADR-015), feature 010. The webhook foundation designed in feature 001 (US5), built
-- here: sources (secrets by reference only), raw-first deliveries de-duplicated per source and delivery id, and
-- SNS subscription confirmations waiting for an administrator.

CREATE TABLE webhook_source (
  id                    TEXT PRIMARY KEY,
  key                   TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 3 AND 40 AND key NOT GLOB '*[^a-z0-9-]*'),
  source_type           TEXT NOT NULL CHECK (source_type IN ('ses_events','ses_inbound','generic_events','generic_inbound')),
  verification_mode     TEXT NOT NULL CHECK (verification_mode IN ('hmac_sha256','sns')),
  secret_ref            TEXT CHECK (secret_ref IS NULL OR secret_ref GLOB 'WEBHOOK_SECRET_*'),
  previous_secret_ref   TEXT CHECK (previous_secret_ref IS NULL OR previous_secret_ref GLOB 'WEBHOOK_PREVIOUS_SECRET_*'),
  previous_secret_until TEXT,
  sns_topic_arns_json   TEXT CHECK (sns_topic_arns_json IS NULL OR json_valid(sns_topic_arns_json)),
  window_seconds        INTEGER NOT NULL CHECK (window_seconds > 0),
  max_body_bytes        INTEGER NOT NULL CHECK (max_body_bytes > 0),
  enabled               INTEGER NOT NULL CHECK (enabled IN (0,1)),
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  CHECK (verification_mode <> 'hmac_sha256' OR enabled = 0 OR secret_ref IS NOT NULL),
  CHECK (verification_mode <> 'sns' OR enabled = 0 OR
    (sns_topic_arns_json IS NOT NULL AND json_array_length(sns_topic_arns_json) >= 1))
);
CREATE TRIGGER webhook_source_fixed BEFORE UPDATE OF id, key, source_type, verification_mode, created_by, created_at
  ON webhook_source
BEGIN SELECT RAISE(ABORT, 'what a source is never changes'); END;
CREATE TRIGGER webhook_source_no_delete BEFORE DELETE ON webhook_source
BEGIN SELECT RAISE(ABORT, 'a source cannot be deleted; disable it'); END;

CREATE TABLE webhook_event (
  id                    TEXT PRIMARY KEY,
  source_id             TEXT NOT NULL REFERENCES webhook_source (id),
  delivery_id           TEXT NOT NULL CHECK (length(delivery_id) BETWEEN 1 AND 200),
  received_at           TEXT NOT NULL,
  verification          TEXT NOT NULL CHECK (verification IN ('verified','failed','not_verifiable','blocked_phi','oversized')),
  failure_code          TEXT,
  processing            TEXT NOT NULL CHECK (processing IN ('pending','processed','unmatched','ignored','failed')),
  duplicate_count       INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  raw_headers_json      TEXT CHECK (raw_headers_json IS NULL OR json_valid(raw_headers_json)),
  raw_body              TEXT,
  body_removed_at       TEXT,
  processed_at          TEXT,
  kind                  TEXT,
  subscription_url_host TEXT,
  UNIQUE (source_id, delivery_id),
  -- A delivery that was blocked or oversized keeps no content.
  CHECK (verification NOT IN ('blocked_phi','oversized') OR (raw_body IS NULL AND raw_headers_json IS NULL)),
  -- Only a verified delivery can be processed.
  CHECK (verification = 'verified' OR processing IN ('pending','ignored'))
);
CREATE INDEX webhook_event_received ON webhook_event (received_at);
CREATE INDEX webhook_event_processing ON webhook_event (processing);
CREATE TRIGGER webhook_event_fixed BEFORE UPDATE OF id, source_id, delivery_id, received_at, verification,
  failure_code, subscription_url_host ON webhook_event
BEGIN SELECT RAISE(ABORT, 'a delivery and its verification never change'); END;
-- The raw content may only be removed, never written after the fact.
CREATE TRIGGER webhook_event_raw_once BEFORE UPDATE OF raw_body, raw_headers_json ON webhook_event
WHEN (NEW.raw_body IS NOT NULL AND NEW.raw_body IS NOT OLD.raw_body)
  OR (NEW.raw_headers_json IS NOT NULL AND NEW.raw_headers_json IS NOT OLD.raw_headers_json)
BEGIN SELECT RAISE(ABORT, 'raw content can only be removed'); END;
CREATE TRIGGER webhook_event_no_delete BEFORE DELETE ON webhook_event
BEGIN SELECT RAISE(ABORT, 'a delivery cannot be deleted'); END;

CREATE TABLE sns_subscription (
  id               TEXT PRIMARY KEY,
  source_id        TEXT NOT NULL REFERENCES webhook_source (id),
  topic_arn        TEXT NOT NULL,
  webhook_event_id TEXT NOT NULL UNIQUE REFERENCES webhook_event (id),
  status           TEXT NOT NULL CHECK (status IN ('pending','confirmed','refused')),
  decided_by       TEXT,
  decided_at       TEXT,
  CHECK ((status = 'pending') = (decided_by IS NULL))
);
CREATE TRIGGER sns_subscription_decided_once BEFORE UPDATE ON sns_subscription
WHEN OLD.status <> 'pending'
BEGIN SELECT RAISE(ABORT, 'a subscription decision is final'); END;
CREATE TRIGGER sns_subscription_no_delete BEFORE DELETE ON sns_subscription
BEGIN SELECT RAISE(ABORT, 'a subscription cannot be deleted'); END;

-- Two sources for Amazon SES, disabled until an administrator sets their topic ARNs.
INSERT INTO webhook_source (id, key, source_type, verification_mode, window_seconds, max_body_bytes, enabled,
  created_by, created_at, updated_at)
VALUES
  ('webhook-source-ses-events', 'ses-events', 'ses_events', 'sns', 3600, 262144, 0, 'system:seed',
   '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
  ('webhook-source-ses-inbound', 'ses-inbound', 'ses_inbound', 'sns', 3600, 262144, 0, 'system:seed',
   '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z');
