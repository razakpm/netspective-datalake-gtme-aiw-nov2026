-- Interim SQLite migration (ADR-015), feature 011. Intent assessments, next best actions, decisions, the
-- watcher's cursor and the accounts waiting to be re-evaluated. Identifiers, codes, references and short
-- rationales only. Every version is kept with no deletion (clarified 2026-12-04).

CREATE TABLE intent_assessment (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES account (id),
  version_no      INTEGER NOT NULL CHECK (version_no >= 1),
  dimensions_json TEXT NOT NULL CHECK (json_valid(dimensions_json)),
  confidence      TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  buying_stage    TEXT NOT NULL CHECK (buying_stage IN ('not_a_target','no_signal','problem_suspected',
                    'problem_confirmed','engaged','qualifying','scoping','deferred')),
  score           INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  rationale       TEXT NOT NULL CHECK (length(rationale) BETWEEN 1 AND 600),
  rules_version   TEXT NOT NULL CHECK (length(rules_version) >= 1),
  inputs_hash     TEXT NOT NULL CHECK (length(inputs_hash) >= 1),
  trigger         TEXT NOT NULL CHECK (trigger IN ('event','nightly','request','go_live')),
  created_at      TEXT NOT NULL,
  UNIQUE (account_id, version_no)
);
CREATE TRIGGER intent_assessment_no_update BEFORE UPDATE ON intent_assessment
BEGIN SELECT RAISE(ABORT, 'an assessment version never changes'); END;
CREATE TRIGGER intent_assessment_no_delete BEFORE DELETE ON intent_assessment
BEGIN SELECT RAISE(ABORT, 'an assessment version cannot be deleted'); END;

CREATE TABLE next_best_action (
  id                      TEXT PRIMARY KEY,
  account_id              TEXT NOT NULL REFERENCES account (id),
  assessment_id           TEXT NOT NULL REFERENCES intent_assessment (id),
  action                  TEXT NOT NULL CHECK (action IN ('do_nothing','research_account','verify_icp',
                            'enrich_stakeholder','request_artifact','invite_offer_1','invite_offer_6',
                            'offer_offer_5','schedule_call','request_qualification_info','prepare_brief',
                            'prepare_paid_scope','alert_service_lead','suppress_contact','disqualify_or_defer')),
  target_kind             TEXT NOT NULL CHECK (target_kind IN ('account','contact','stakeholder_role')),
  target_id               TEXT NOT NULL CHECK (length(target_id) >= 1),
  reason                  TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 600),
  why_json                TEXT NOT NULL CHECK (json_valid(why_json)
                            AND coalesce(length(json_extract(why_json, '$.this')), 0) BETWEEN 1 AND 300
                            AND coalesce(length(json_extract(why_json, '$.now')), 0) BETWEEN 1 AND 300
                            AND coalesce(length(json_extract(why_json, '$.person')), 0) BETWEEN 1 AND 300
                            AND coalesce(length(json_extract(why_json, '$.wouldChange')), 0) BETWEEN 1 AND 300),
  evidence_refs_json      TEXT NOT NULL CHECK (json_valid(evidence_refs_json)
                            AND json_array_length(evidence_refs_json) >= 1),
  contradicting_refs_json TEXT NOT NULL CHECK (json_valid(contradicting_refs_json)
                            AND json_type(contradicting_refs_json) = 'array'),
  urgency                 TEXT NOT NULL CHECK (urgency IN ('low','normal','high')),
  confidence              TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  owner_role              TEXT NOT NULL CHECK (length(owner_role) >= 1),
  approval                TEXT NOT NULL CHECK (approval IN ('none','decide','approve')),
  review_at               TEXT NOT NULL,
  alternatives_json       TEXT NOT NULL CHECK (json_valid(alternatives_json)
                            AND json_array_length(alternatives_json) <= 2),
  allowed_json            TEXT NOT NULL CHECK (json_valid(allowed_json)),
  assisted                INTEGER NOT NULL CHECK (assisted IN (0,1)),
  ai_invocation_id        TEXT REFERENCES ai_invocation (id),
  model                   TEXT,
  prompt_version          TEXT,
  fallback_reason         TEXT,
  state                   TEXT NOT NULL CHECK (state IN ('open','snoozed','accepted','rejected','superseded','expired')),
  snoozed_until           TEXT,
  superseded_by           TEXT REFERENCES next_best_action (id) DEFERRABLE INITIALLY DEFERRED,
  superseded_reason       TEXT CHECK (superseded_reason IS NULL OR superseded_reason IN ('capacity','suppression',
                            'icp','confidence','qualification','inputs_changed','snooze_ended')),
  no_longer_allowed_rule  TEXT,
  inputs_changed_at       TEXT,
  rules_version           TEXT NOT NULL,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL,
  CHECK (assisted = 0 OR (ai_invocation_id IS NOT NULL AND model IS NOT NULL)),
  CHECK ((state = 'snoozed') = (snoozed_until IS NOT NULL)),
  CHECK ((state = 'superseded') = (superseded_reason IS NOT NULL))
);
-- One open-or-snoozed action per account (research R-09): concurrent evaluations cannot create two.
CREATE UNIQUE INDEX next_best_action_one_open ON next_best_action (account_id)
  WHERE state IN ('open','snoozed');
CREATE INDEX next_best_action_state_review ON next_best_action (state, review_at);
CREATE INDEX next_best_action_account ON next_best_action (account_id, created_at);
CREATE TRIGGER next_best_action_no_delete BEFORE DELETE ON next_best_action
BEGIN SELECT RAISE(ABORT, 'a next best action cannot be deleted'); END;
CREATE TRIGGER next_best_action_fixed BEFORE UPDATE OF id, account_id, assessment_id, action, target_kind,
  target_id, reason, why_json, evidence_refs_json, contradicting_refs_json, urgency, confidence, owner_role,
  approval, review_at, alternatives_json, allowed_json, assisted, ai_invocation_id, model, prompt_version,
  fallback_reason, rules_version, created_at ON next_best_action
BEGIN SELECT RAISE(ABORT, 'what a next best action proposed never changes'); END;
CREATE TRIGGER next_best_action_final BEFORE UPDATE ON next_best_action
WHEN OLD.state IN ('accepted','rejected','superseded','expired') AND (
  NEW.state IS NOT OLD.state OR NEW.snoozed_until IS NOT OLD.snoozed_until
  OR NEW.superseded_by IS NOT OLD.superseded_by OR NEW.superseded_reason IS NOT OLD.superseded_reason
  OR (OLD.state <> 'accepted' AND (NEW.no_longer_allowed_rule IS NOT OLD.no_longer_allowed_rule
    OR NEW.inputs_changed_at IS NOT OLD.inputs_changed_at)))
BEGIN SELECT RAISE(ABORT, 'a decided, superseded or expired action is final'); END;

CREATE TABLE nba_decision (
  id             TEXT PRIMARY KEY,
  action_id      TEXT NOT NULL REFERENCES next_best_action (id),
  decision       TEXT NOT NULL CHECK (decision IN ('accept','reject','snooze')),
  reason_code    TEXT CHECK (reason_code IS NULL OR reason_code IN ('wrong_timing','wrong_person',
                   'evidence_wrong','already_in_hand','not_a_fit','other')),
  notes          TEXT CHECK (notes IS NULL OR length(notes) BETWEEN 1 AND 300),
  owner_user_id  TEXT,
  owner_role     TEXT,
  due_on         TEXT,
  snoozed_until  TEXT,
  decided_by     TEXT NOT NULL,
  decided_at     TEXT NOT NULL,
  CHECK (decision <> 'reject' OR reason_code IS NOT NULL),
  CHECK (decision <> 'snooze' OR snoozed_until IS NOT NULL),
  CHECK (decision <> 'accept' OR owner_user_id IS NOT NULL OR owner_role IS NOT NULL)
);
CREATE INDEX nba_decision_action ON nba_decision (action_id);
CREATE TRIGGER nba_decision_no_update BEFORE UPDATE ON nba_decision
BEGIN SELECT RAISE(ABORT, 'a decision never changes'); END;
CREATE TRIGGER nba_decision_no_delete BEFORE DELETE ON nba_decision
BEGIN SELECT RAISE(ABORT, 'a decision cannot be deleted'); END;

CREATE TABLE intent_cursor (
  name             TEXT PRIMARY KEY,
  last_occurred_at TEXT NOT NULL,
  last_event_id    TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
INSERT INTO intent_cursor (name, last_occurred_at, last_event_id, updated_at)
VALUES ('outbox', '1970-01-01T00:00:00.000Z', '', '1970-01-01T00:00:00.000Z');

CREATE TABLE intent_pending (
  account_id    TEXT PRIMARY KEY REFERENCES account (id),
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  reasons_json  TEXT NOT NULL CHECK (json_valid(reasons_json))
);
