-- Interim SQLite migration (ADR-015), feature 009 (ADR-023). Content opportunities, versioned content in
-- which every fact statement is an approved claim, and the review of a version. Nothing here sends anything,
-- and no column holds a price, an amount or a secret. The account gains a country for the jurisdiction rule.

ALTER TABLE account ADD COLUMN country TEXT CHECK (country IS NULL OR (length(country) = 2 AND country = upper(country) AND country GLOB '[A-Z][A-Z]'));

CREATE TABLE content_opportunity (
  id                TEXT PRIMARY KEY,
  icp_key           TEXT NOT NULL,
  persona_key       TEXT NOT NULL,
  offer_id          TEXT NOT NULL REFERENCES engagement_offer (id),
  substantive_point TEXT NOT NULL CHECK (length(substantive_point) >= 1 AND length(substantive_point) <= 500),
  theme_key         TEXT,
  status            TEXT NOT NULL CHECK (status IN ('idea','drafting','in_review','approved','retired')),
  lock_no           INTEGER NOT NULL CHECK (lock_no >= 1),
  created_by        TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE TRIGGER content_opportunity_fixed BEFORE UPDATE OF id, icp_key, persona_key, offer_id,
  created_by, created_at ON content_opportunity
BEGIN SELECT RAISE(ABORT, 'what an opportunity is for never changes'); END;
CREATE TRIGGER content_opportunity_retired BEFORE UPDATE ON content_opportunity
WHEN OLD.status = 'retired'
BEGIN SELECT RAISE(ABORT, 'a retired opportunity is final'); END;
CREATE TRIGGER content_opportunity_no_delete BEFORE DELETE ON content_opportunity
BEGIN SELECT RAISE(ABORT, 'an opportunity cannot be deleted'); END;

CREATE TABLE content_opportunity_source (
  id             TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES content_opportunity (id),
  kind           TEXT NOT NULL CHECK (kind IN ('hypothesis','signal','evidence')),
  ref_id         TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('supporting','contradicting')),
  added_by       TEXT NOT NULL,
  added_at       TEXT NOT NULL,
  UNIQUE (opportunity_id, kind, ref_id)
);
CREATE TRIGGER content_opportunity_source_no_update BEFORE UPDATE ON content_opportunity_source
BEGIN SELECT RAISE(ABORT, 'a source never changes'); END;
CREATE TRIGGER content_opportunity_source_no_delete BEFORE DELETE ON content_opportunity_source
BEGIN SELECT RAISE(ABORT, 'a source cannot be deleted'); END;

CREATE TABLE content_opportunity_history (
  id             TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES content_opportunity (id),
  from_status    TEXT,
  to_status      TEXT NOT NULL,
  reason         TEXT CHECK (reason IS NULL OR length(reason) <= 300),
  changed_by     TEXT NOT NULL,
  changed_at     TEXT NOT NULL,
  CHECK (to_status <> 'retired' OR reason IS NOT NULL)
);
CREATE TRIGGER content_opportunity_history_no_update BEFORE UPDATE ON content_opportunity_history
BEGIN SELECT RAISE(ABORT, 'history never changes'); END;
CREATE TRIGGER content_opportunity_history_no_delete BEFORE DELETE ON content_opportunity_history
BEGIN SELECT RAISE(ABORT, 'history cannot be deleted'); END;

CREATE TABLE content_asset (
  id                 TEXT PRIMARY KEY,
  opportunity_id     TEXT NOT NULL REFERENCES content_opportunity (id),
  title              TEXT NOT NULL CHECK (length(title) >= 1 AND length(title) <= 120),
  current_version_no INTEGER NOT NULL CHECK (current_version_no >= 1),
  lock_no            INTEGER NOT NULL CHECK (lock_no >= 1),
  created_by         TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE TRIGGER content_asset_fixed BEFORE UPDATE OF id, opportunity_id, created_by, created_at ON content_asset
BEGIN SELECT RAISE(ABORT, 'what an asset belongs to never changes'); END;
CREATE TRIGGER content_asset_no_delete BEFORE DELETE ON content_asset
BEGIN SELECT RAISE(ABORT, 'an asset cannot be deleted'); END;

CREATE TABLE content_asset_version (
  id               TEXT PRIMARY KEY,
  asset_id         TEXT NOT NULL REFERENCES content_asset (id),
  version_no       INTEGER NOT NULL CHECK (version_no >= 1),
  core_json        TEXT NOT NULL CHECK (json_valid(core_json)),
  persona_json     TEXT NOT NULL CHECK (json_valid(persona_json)),
  account_json     TEXT NOT NULL CHECK (json_valid(account_json)),
  text_hash        TEXT NOT NULL,
  source           TEXT NOT NULL CHECK (source IN ('human','assistant')),
  ai_invocation_id TEXT REFERENCES ai_invocation (id),
  model            TEXT,
  prompt_version   TEXT,
  schema_version   TEXT,
  change_reason    TEXT CHECK (change_reason IS NULL OR (length(change_reason) >= 3 AND length(change_reason) <= 300)),
  created_by       TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  UNIQUE (asset_id, version_no),
  CHECK (version_no = 1 OR change_reason IS NOT NULL),
  CHECK (source <> 'assistant' OR (ai_invocation_id IS NOT NULL AND model IS NOT NULL))
);
CREATE TRIGGER content_asset_version_no_update BEFORE UPDATE ON content_asset_version
BEGIN SELECT RAISE(ABORT, 'a content version never changes'); END;
CREATE TRIGGER content_asset_version_no_delete BEFORE DELETE ON content_asset_version
BEGIN SELECT RAISE(ABORT, 'a content version cannot be deleted'); END;

CREATE TABLE content_claim_link (
  version_id       TEXT NOT NULL REFERENCES content_asset_version (id),
  statement_ref    TEXT NOT NULL,
  claim_id         TEXT NOT NULL,
  claim_version_no INTEGER NOT NULL CHECK (claim_version_no >= 1),
  PRIMARY KEY (version_id, statement_ref)
);
CREATE INDEX content_claim_link_claim ON content_claim_link (claim_id);
CREATE TRIGGER content_claim_link_no_update BEFORE UPDATE ON content_claim_link
BEGIN SELECT RAISE(ABORT, 'a claim link never changes'); END;
CREATE TRIGGER content_claim_link_no_delete BEFORE DELETE ON content_claim_link
BEGIN SELECT RAISE(ABORT, 'a claim link cannot be deleted'); END;

CREATE TABLE content_review (
  id                  TEXT PRIMARY KEY,
  version_id          TEXT NOT NULL REFERENCES content_asset_version (id),
  decision            TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  findings_json       TEXT NOT NULL CHECK (json_valid(findings_json)),
  phrase_list_version INTEGER,
  reason              TEXT CHECK (reason IS NULL OR (length(reason) >= 3 AND length(reason) <= 300)),
  reviewer_id         TEXT NOT NULL,
  author_id           TEXT NOT NULL,
  reviewed_at         TEXT NOT NULL,
  CHECK (reviewer_id <> author_id),
  CHECK (decision <> 'rejected' OR reason IS NOT NULL)
);
CREATE INDEX content_review_version ON content_review (version_id, reviewed_at);
CREATE TRIGGER content_review_no_update BEFORE UPDATE ON content_review
BEGIN SELECT RAISE(ABORT, 'a review never changes'); END;
CREATE TRIGGER content_review_no_delete BEFORE DELETE ON content_review
BEGIN SELECT RAISE(ABORT, 'a review cannot be deleted'); END;
