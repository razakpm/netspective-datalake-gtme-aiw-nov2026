-- Interim SQLite migration (ADR-015), feature 008 (ADR-022). Scope requests for a paid engagement. A
-- request holds what is in scope; there is no price, staffing, service-level or warranty column, and
-- creating one sends nothing.

CREATE TABLE scope_request (
  id                  TEXT PRIMARY KEY,
  qualification_id    TEXT NOT NULL REFERENCES qualification (id),
  workshop_id         TEXT NOT NULL REFERENCES workshop (id),
  account_id          TEXT NOT NULL REFERENCES account (id),
  offer_id            TEXT NOT NULL REFERENCES engagement_offer (id),
  engagement_type_key TEXT NOT NULL REFERENCES paid_engagement_type (key),
  state               TEXT NOT NULL CHECK (state IN ('requested','withdrawn')),
  current_revision_no INTEGER NOT NULL CHECK (current_revision_no >= 1),
  lock_no             INTEGER NOT NULL CHECK (lock_no >= 1),
  created_by          TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  withdrawn_by        TEXT,
  withdrawn_at        TEXT,
  withdraw_reason     TEXT CHECK (withdraw_reason IS NULL
    OR (length(withdraw_reason) >= 3 AND length(withdraw_reason) <= 300)),
  CHECK ((state = 'withdrawn') = (withdrawn_by IS NOT NULL)),
  CHECK ((state = 'withdrawn') = (withdrawn_at IS NOT NULL)),
  CHECK ((state = 'withdrawn') = (withdraw_reason IS NOT NULL))
);
CREATE UNIQUE INDEX scope_request_one_open ON scope_request (qualification_id)
  WHERE state = 'requested';
CREATE INDEX scope_request_account ON scope_request (account_id, created_at);
CREATE TRIGGER scope_request_links_fixed BEFORE UPDATE OF id, qualification_id, workshop_id,
  account_id, offer_id, engagement_type_key, created_by, created_at ON scope_request
BEGIN SELECT RAISE(ABORT, 'what a scope request links to never changes'); END;
CREATE TRIGGER scope_request_withdrawn_final BEFORE UPDATE ON scope_request
WHEN OLD.state = 'withdrawn'
BEGIN SELECT RAISE(ABORT, 'a withdrawn scope request is final'); END;
CREATE TRIGGER scope_request_no_delete BEFORE DELETE ON scope_request
BEGIN SELECT RAISE(ABORT, 'a scope request cannot be deleted'); END;

CREATE TABLE scope_request_revision (
  id               TEXT PRIMARY KEY,
  scope_request_id TEXT NOT NULL REFERENCES scope_request (id),
  revision_no      INTEGER NOT NULL CHECK (revision_no >= 1),
  formats_json     TEXT NOT NULL CHECK (json_valid(formats_json) AND json_array_length(formats_json) <= 12),
  sources_json     TEXT NOT NULL CHECK (json_valid(sources_json) AND json_array_length(sources_json) <= 8),
  senders_json     TEXT NOT NULL CHECK (json_valid(senders_json) AND json_array_length(senders_json) <= 20),
  use_case         TEXT NOT NULL CHECK (length(use_case) >= 1 AND length(use_case) <= 300),
  environment      TEXT NOT NULL CHECK (length(environment) >= 1 AND length(environment) <= 120),
  change_reason    TEXT CHECK (change_reason IS NULL OR (length(change_reason) >= 3 AND length(change_reason) <= 300)),
  evaluation_id    TEXT NOT NULL REFERENCES qualification_evaluation (id),
  edited_by        TEXT NOT NULL,
  edited_at        TEXT NOT NULL,
  UNIQUE (scope_request_id, revision_no),
  CHECK (revision_no = 1 OR change_reason IS NOT NULL)
);
CREATE TRIGGER scope_request_revision_no_update BEFORE UPDATE ON scope_request_revision
BEGIN SELECT RAISE(ABORT, 'a scope request revision never changes'); END;
CREATE TRIGGER scope_request_revision_no_delete BEFORE DELETE ON scope_request_revision
BEGIN SELECT RAISE(ABORT, 'a scope request revision cannot be deleted'); END;
