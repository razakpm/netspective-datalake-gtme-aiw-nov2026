-- Interim SQLite migration (ADR-015), feature 008 (ADR-022). Qualification of a held workshop: the eleven
-- fact rows with their evidence and versions, the versioned rule set, stored evaluations, the assistant's
-- advisory drafts, outcomes and scoping calls. Nothing here sends anything, and no column holds a price,
-- fee, rate, discount, budget figure, staffing level, service level or warranty.

CREATE TABLE qualification (
  id          TEXT PRIMARY KEY,
  workshop_id TEXT NOT NULL UNIQUE REFERENCES workshop (id),
  account_id  TEXT NOT NULL REFERENCES account (id),
  contact_id  TEXT NOT NULL REFERENCES contact (id),
  offer_id    TEXT NOT NULL REFERENCES engagement_offer (id),
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX qualification_account ON qualification (account_id, offer_id);
CREATE TRIGGER qualification_fixed BEFORE UPDATE ON qualification
BEGIN SELECT RAISE(ABORT, 'a qualification record never changes'); END;
CREATE TRIGGER qualification_no_delete BEFORE DELETE ON qualification
BEGIN SELECT RAISE(ABORT, 'a qualification cannot be deleted'); END;

CREATE TABLE problem_statement (
  id               TEXT PRIMARY KEY,
  qualification_id TEXT NOT NULL REFERENCES qualification (id),
  revision_no      INTEGER NOT NULL CHECK (revision_no >= 1),
  statement        TEXT NOT NULL CHECK (length(statement) >= 1 AND length(statement) <= 500),
  hypothesis_id    TEXT REFERENCES account_hypothesis (id),
  finding_id       TEXT REFERENCES workshop_finding (id),
  recorded_by      TEXT NOT NULL,
  recorded_at      TEXT NOT NULL,
  UNIQUE (qualification_id, revision_no)
);
CREATE TRIGGER problem_statement_no_update BEFORE UPDATE ON problem_statement
BEGIN SELECT RAISE(ABORT, 'a problem statement revision never changes'); END;
CREATE TRIGGER problem_statement_no_delete BEFORE DELETE ON problem_statement
BEGIN SELECT RAISE(ABORT, 'a problem statement revision cannot be deleted'); END;

CREATE TABLE qualification_evidence (
  id               TEXT PRIMARY KEY,
  qualification_id TEXT NOT NULL REFERENCES qualification (id),
  kind             TEXT NOT NULL CHECK (kind IN ('record','note')),
  evidence_ref_id  TEXT REFERENCES evidence_reference (id),
  note             TEXT CHECK (note IS NULL OR length(note) <= 500),
  source           TEXT CHECK (source IS NULL OR source IN ('workshop','call','email')),
  stated_by_label  TEXT CHECK (stated_by_label IS NULL OR length(stated_by_label) <= 120),
  buyer_side       INTEGER CHECK (buyer_side IS NULL OR buyer_side IN (0,1)),
  occurred_on      TEXT,
  recorded_by      TEXT NOT NULL,
  recorded_at      TEXT NOT NULL,
  CHECK (kind <> 'record' OR (evidence_ref_id IS NOT NULL AND note IS NULL AND source IS NULL
    AND stated_by_label IS NULL AND buyer_side IS NULL AND occurred_on IS NULL)),
  CHECK (kind <> 'note' OR (evidence_ref_id IS NULL AND note IS NOT NULL AND source IS NOT NULL
    AND stated_by_label IS NOT NULL AND buyer_side IS NOT NULL AND occurred_on IS NOT NULL))
);
CREATE INDEX qualification_evidence_qualification ON qualification_evidence (qualification_id);
CREATE TRIGGER qualification_evidence_no_update BEFORE UPDATE ON qualification_evidence
BEGIN SELECT RAISE(ABORT, 'evidence is never edited'); END;
CREATE TRIGGER qualification_evidence_no_delete BEFORE DELETE ON qualification_evidence
BEGIN SELECT RAISE(ABORT, 'evidence cannot be deleted'); END;

CREATE TABLE qualification_evidence_flag (
  id         TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL REFERENCES qualification_evidence (id),
  reason     TEXT NOT NULL CHECK (length(reason) >= 3 AND length(reason) <= 300),
  flagged_by TEXT NOT NULL,
  flagged_at TEXT NOT NULL
);
CREATE INDEX qualification_evidence_flag_evidence ON qualification_evidence_flag (evidence_id);
CREATE TRIGGER qualification_evidence_flag_no_update BEFORE UPDATE ON qualification_evidence_flag
BEGIN SELECT RAISE(ABORT, 'a flag is never edited'); END;
CREATE TRIGGER qualification_evidence_flag_no_delete BEFORE DELETE ON qualification_evidence_flag
BEGIN SELECT RAISE(ABORT, 'a flag cannot be deleted'); END;

CREATE TABLE qualification_fact (
  id                 TEXT PRIMARY KEY,
  qualification_id   TEXT NOT NULL REFERENCES qualification (id),
  dimension          TEXT NOT NULL CHECK (dimension IN ('problem','impact','owner','champion',
    'economic_buyer','urgency','funding_path','scope','evidence_available','next_step','budget_owner')),
  status             TEXT NOT NULL CHECK (status IN ('confirmed','hypothesised','unknown','none')),
  current_version_no INTEGER NOT NULL CHECK (current_version_no >= 1),
  lock_no            INTEGER NOT NULL CHECK (lock_no >= 1),
  updated_at         TEXT NOT NULL,
  UNIQUE (qualification_id, dimension),
  CHECK (status <> 'none' OR dimension = 'funding_path')
);
CREATE TRIGGER qualification_fact_identity BEFORE UPDATE OF id, qualification_id, dimension
  ON qualification_fact
BEGIN SELECT RAISE(ABORT, 'what a fact is never changes'); END;
CREATE TRIGGER qualification_fact_no_delete BEFORE DELETE ON qualification_fact
BEGIN SELECT RAISE(ABORT, 'a fact is never deleted'); END;

CREATE TABLE sql_rule (
  id           TEXT PRIMARY KEY,
  version_no   INTEGER NOT NULL UNIQUE CHECK (version_no >= 1),
  content_json TEXT NOT NULL CHECK (json_valid(content_json)),
  rationale    TEXT NOT NULL CHECK (length(rationale) >= 10 AND length(rationale) <= 500),
  status       TEXT NOT NULL CHECK (status IN ('proposed','approved')),
  proposed_by  TEXT NOT NULL,
  proposed_at  TEXT NOT NULL,
  approved_by  TEXT,
  approved_at  TEXT,
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL
    AND approved_by <> proposed_by)),
  CHECK (status <> 'proposed' OR (approved_by IS NULL AND approved_at IS NULL))
);
CREATE TRIGGER sql_rule_identity BEFORE UPDATE OF id, version_no, content_json, rationale,
  proposed_by, proposed_at ON sql_rule
BEGIN SELECT RAISE(ABORT, 'a rule set version never changes'); END;
CREATE TRIGGER sql_rule_approved BEFORE UPDATE ON sql_rule
WHEN OLD.status = 'approved'
BEGIN SELECT RAISE(ABORT, 'an approved rule set version never changes'); END;
CREATE TRIGGER sql_rule_no_delete BEFORE DELETE ON sql_rule
BEGIN SELECT RAISE(ABORT, 'a rule set version cannot be deleted'); END;

-- Version 1 is the baseline hypothesis (open question #56), approved by the seed, not by a person.
INSERT INTO sql_rule (id, version_no, content_json, rationale, status, proposed_by, proposed_at,
  approved_by, approved_at)
VALUES ('sql-rule-v1', 1,
  '{"offers":{"offer-1":{"conditions":["economic_buyer_named_confirmed","funding_confirmed_in_session"]},"offer-6":{"conditions":["pilot_owner_named_confirmed","economic_buyer_named_confirmed","budget_owner_named_confirmed"]}}}',
  'baseline hypothesis', 'approved', 'system', '2026-12-02T00:00:00.000Z', 'system:seed',
  '2026-12-02T00:00:00.000Z');

CREATE TABLE qualification_evaluation (
  id               TEXT PRIMARY KEY,
  qualification_id TEXT NOT NULL REFERENCES qualification (id),
  rule_id          TEXT NOT NULL REFERENCES sql_rule (id),
  rule_version_no  INTEGER NOT NULL CHECK (rule_version_no >= 1),
  offer_key        TEXT NOT NULL,
  sql_met          INTEGER NOT NULL CHECK (sql_met IN (0,1)),
  conditions_json  TEXT NOT NULL CHECK (json_valid(conditions_json)),
  facts_read_json  TEXT NOT NULL CHECK (json_valid(facts_read_json)),
  trigger          TEXT NOT NULL CHECK (trigger IN ('fact_change','rule_change','read')),
  evaluated_by     TEXT,
  evaluated_at     TEXT NOT NULL
);
CREATE INDEX qualification_evaluation_latest ON qualification_evaluation (qualification_id, evaluated_at);
CREATE TRIGGER qualification_evaluation_no_update BEFORE UPDATE ON qualification_evaluation
BEGIN SELECT RAISE(ABORT, 'an evaluation never changes'); END;
CREATE TRIGGER qualification_evaluation_no_delete BEFORE DELETE ON qualification_evaluation
BEGIN SELECT RAISE(ABORT, 'an evaluation cannot be deleted'); END;

CREATE TABLE qualification_assessment (
  id                       TEXT PRIMARY KEY,
  qualification_id         TEXT NOT NULL REFERENCES qualification (id),
  evaluation_id            TEXT NOT NULL REFERENCES qualification_evaluation (id),
  verdict                  TEXT NOT NULL CHECK (verdict IN ('qualified','not_qualified','defer')),
  content_json             TEXT NOT NULL CHECK (json_valid(content_json)),
  rule_conflict            INTEGER NOT NULL CHECK (rule_conflict IN (0,1)),
  injection_flagged        INTEGER NOT NULL CHECK (injection_flagged IN (0,1)),
  ai_invocation_id         TEXT NOT NULL REFERENCES ai_invocation (id),
  model                    TEXT NOT NULL,
  prompt_version           TEXT NOT NULL,
  schema_version           TEXT NOT NULL,
  confidence               TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  rationale                TEXT NOT NULL CHECK (length(rationale) <= 300),
  review_status            TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('unreviewed','accepted','dismissed')),
  accepted_dimensions_json TEXT CHECK (accepted_dimensions_json IS NULL OR json_valid(accepted_dimensions_json)),
  reviewed_by              TEXT,
  reviewed_at              TEXT,
  created_by               TEXT NOT NULL,
  created_at               TEXT NOT NULL,
  CHECK ((review_status = 'unreviewed') = (reviewed_by IS NULL)),
  CHECK ((review_status = 'unreviewed') = (reviewed_at IS NULL)),
  CHECK (accepted_dimensions_json IS NULL OR review_status = 'accepted')
);
CREATE INDEX qualification_assessment_qualification ON qualification_assessment (qualification_id, created_at);
CREATE TRIGGER qualification_assessment_fixed BEFORE UPDATE OF id, qualification_id, evaluation_id,
  verdict, content_json, rule_conflict, injection_flagged, ai_invocation_id, model, prompt_version,
  schema_version, confidence, rationale, created_by, created_at ON qualification_assessment
BEGIN SELECT RAISE(ABORT, 'a draft never changes; only its review is recorded'); END;
CREATE TRIGGER qualification_assessment_review_once BEFORE UPDATE ON qualification_assessment
WHEN OLD.review_status <> 'unreviewed'
BEGIN SELECT RAISE(ABORT, 'a draft is reviewed once'); END;
CREATE TRIGGER qualification_assessment_no_delete BEFORE DELETE ON qualification_assessment
BEGIN SELECT RAISE(ABORT, 'a draft cannot be deleted'); END;

CREATE TABLE qualification_fact_version (
  id                TEXT PRIMARY KEY,
  fact_id           TEXT NOT NULL REFERENCES qualification_fact (id),
  version_no        INTEGER NOT NULL CHECK (version_no >= 1),
  status            TEXT NOT NULL CHECK (status IN ('confirmed','hypothesised','unknown','none')),
  value_json        TEXT CHECK (value_json IS NULL OR json_valid(value_json)),
  source            TEXT CHECK (source IS NULL OR source IN ('workshop','call','email')),
  occurred_on       TEXT,
  basis             TEXT CHECK (basis IS NULL OR length(basis) <= 300),
  change_reason     TEXT CHECK (change_reason IS NULL OR length(change_reason) <= 300),
  via_assessment_id TEXT REFERENCES qualification_assessment (id),
  recorded_by       TEXT NOT NULL,
  recorded_at       TEXT NOT NULL,
  UNIQUE (fact_id, version_no),
  CHECK (status NOT IN ('confirmed','none') OR (source IS NOT NULL AND occurred_on IS NOT NULL)),
  CHECK (status <> 'hypothesised' OR basis IS NOT NULL),
  CHECK (status <> 'unknown' OR value_json IS NULL)
);
CREATE TRIGGER qualification_fact_version_none BEFORE INSERT ON qualification_fact_version
WHEN NEW.status = 'none'
  AND (SELECT dimension FROM qualification_fact WHERE id = NEW.fact_id) <> 'funding_path'
BEGIN SELECT RAISE(ABORT, 'none applies to the funding path only'); END;
CREATE TRIGGER qualification_fact_version_no_update BEFORE UPDATE ON qualification_fact_version
BEGIN SELECT RAISE(ABORT, 'a fact version never changes'); END;
CREATE TRIGGER qualification_fact_version_no_delete BEFORE DELETE ON qualification_fact_version
BEGIN SELECT RAISE(ABORT, 'a fact version cannot be deleted'); END;

CREATE TABLE qualification_fact_evidence (
  fact_version_id TEXT NOT NULL REFERENCES qualification_fact_version (id),
  evidence_id     TEXT NOT NULL REFERENCES qualification_evidence (id),
  PRIMARY KEY (fact_version_id, evidence_id)
);
CREATE TRIGGER qualification_fact_evidence_no_update BEFORE UPDATE ON qualification_fact_evidence
BEGIN SELECT RAISE(ABORT, 'an evidence link never changes'); END;
CREATE TRIGGER qualification_fact_evidence_no_delete BEFORE DELETE ON qualification_fact_evidence
BEGIN SELECT RAISE(ABORT, 'an evidence link cannot be deleted'); END;

CREATE TABLE qualification_outcome (
  id               TEXT PRIMARY KEY,
  qualification_id TEXT NOT NULL REFERENCES qualification (id),
  outcome          TEXT NOT NULL CHECK (outcome IN ('qualified','not_qualified','defer')),
  reason_key       TEXT CHECK (reason_key IS NULL OR reason_key IN ('pain_not_material',
    'no_clear_owner','no_funding_path','timing_not_established','procurement_friction',
    'existing_solution_adequate','outside_icp','delivery_capability_mismatch','no_response','other')),
  notes            TEXT CHECK (notes IS NULL OR (length(notes) >= 3 AND length(notes) <= 500)),
  revisit_on       TEXT,
  evaluation_id    TEXT NOT NULL REFERENCES qualification_evaluation (id),
  sql_met          INTEGER NOT NULL CHECK (sql_met IN (0,1)),
  change_reason    TEXT CHECK (change_reason IS NULL OR (length(change_reason) >= 3 AND length(change_reason) <= 300)),
  recorded_by      TEXT NOT NULL,
  recorded_at      TEXT NOT NULL,
  CHECK (outcome <> 'qualified' OR (sql_met = 1 AND reason_key IS NULL)),
  CHECK (outcome = 'qualified' OR reason_key IS NOT NULL),
  CHECK (reason_key IS NOT 'other' OR notes IS NOT NULL),
  CHECK (revisit_on IS NULL OR outcome = 'defer')
);
CREATE INDEX qualification_outcome_latest ON qualification_outcome (qualification_id, recorded_at);
CREATE TRIGGER qualification_outcome_no_update BEFORE UPDATE ON qualification_outcome
BEGIN SELECT RAISE(ABORT, 'an outcome never changes; record a new one'); END;
CREATE TRIGGER qualification_outcome_no_delete BEFORE DELETE ON qualification_outcome
BEGIN SELECT RAISE(ABORT, 'an outcome cannot be deleted'); END;

CREATE TABLE scoping_call (
  id               TEXT PRIMARY KEY,
  qualification_id TEXT NOT NULL REFERENCES qualification (id),
  called_on        TEXT NOT NULL,
  attendees        TEXT NOT NULL CHECK (length(attendees) >= 1 AND length(attendees) <= 200),
  note             TEXT CHECK (note IS NULL OR length(note) <= 300),
  recorded_by      TEXT NOT NULL,
  recorded_at      TEXT NOT NULL
);
CREATE TRIGGER scoping_call_no_update BEFORE UPDATE ON scoping_call
BEGIN SELECT RAISE(ABORT, 'a scoping call record never changes'); END;
CREATE TRIGGER scoping_call_no_delete BEFORE DELETE ON scoping_call
BEGIN SELECT RAISE(ABORT, 'a scoping call record cannot be deleted'); END;
