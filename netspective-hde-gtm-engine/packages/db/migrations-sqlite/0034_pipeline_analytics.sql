-- Interim SQLite migration (ADR-015), feature 012. The pipeline (opportunities, stage history, buyer-confirmed
-- values, outcomes, feedback, qualification events, CRM push queue) and analytics (experiments, the fact ledger,
-- targets, saved reports). Identifiers, codes, references and short checked texts only. Nothing is deleted.
-- No deal value, forecast, weighted pipeline or probability column exists; the only amount is the
-- buyer-confirmed `opportunity_value`.

CREATE TABLE opportunity (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES account (id),
  stage         TEXT NOT NULL CHECK (stage IN ('target_identified','researched','icp_matched','hypothesis_formed',
                  'engaged','offer_requested','session_booked','session_held','problem_validated','qualified',
                  'scoping','proposal','won','lost','deferred','disqualified')),
  state         TEXT NOT NULL CHECK (state IN ('open','closed')),
  offer_key     TEXT,
  paid_type_key TEXT,
  owner_user_id TEXT,
  previous_id   TEXT REFERENCES opportunity (id),
  flags_json    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(flags_json) AND json_type(flags_json) = 'array'),
  opened_by     TEXT NOT NULL CHECK (length(opened_by) >= 1),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  closed_at     TEXT,
  CHECK ((state = 'closed') = (stage IN ('won','lost','deferred','disqualified'))),
  CHECK ((state = 'closed') = (closed_at IS NOT NULL))
);
-- One open opportunity per account.
CREATE UNIQUE INDEX opportunity_one_open ON opportunity (account_id) WHERE state = 'open';
CREATE INDEX opportunity_state_stage ON opportunity (state, stage);
CREATE INDEX opportunity_account ON opportunity (account_id);
CREATE TRIGGER opportunity_flags_insert BEFORE INSERT ON opportunity
WHEN json_valid(NEW.flags_json) AND json_type(NEW.flags_json) = 'array'
  AND EXISTS (SELECT 1 FROM json_each(NEW.flags_json) WHERE value NOT IN ('icp_excluded','trigger_corrected'))
BEGIN SELECT RAISE(ABORT, 'unknown opportunity flag'); END;
CREATE TRIGGER opportunity_flags_update BEFORE UPDATE ON opportunity
WHEN json_valid(NEW.flags_json) AND json_type(NEW.flags_json) = 'array'
  AND EXISTS (SELECT 1 FROM json_each(NEW.flags_json) WHERE value NOT IN ('icp_excluded','trigger_corrected'))
BEGIN SELECT RAISE(ABORT, 'unknown opportunity flag'); END;
CREATE TRIGGER opportunity_closed_final BEFORE UPDATE ON opportunity
WHEN OLD.state = 'closed'
BEGIN SELECT RAISE(ABORT, 'a closed opportunity is final'); END;
CREATE TRIGGER opportunity_fixed_columns BEFORE UPDATE ON opportunity
WHEN NEW.id IS NOT OLD.id OR NEW.account_id IS NOT OLD.account_id OR NEW.previous_id IS NOT OLD.previous_id
  OR NEW.opened_by IS NOT OLD.opened_by OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'only stage, state, offer, paid type, owner, flags and times may change'); END;
CREATE TRIGGER opportunity_no_delete BEFORE DELETE ON opportunity
BEGIN SELECT RAISE(ABORT, 'an opportunity cannot be deleted'); END;

CREATE TABLE opportunity_stage_history (
  id              TEXT PRIMARY KEY,
  opportunity_id  TEXT NOT NULL REFERENCES opportunity (id),
  from_stage      TEXT,
  to_stage        TEXT NOT NULL CHECK (to_stage IN ('target_identified','researched','icp_matched',
                    'hypothesis_formed','engaged','offer_requested','session_booked','session_held',
                    'problem_validated','qualified','scoping','proposal','won','lost','deferred','disqualified')),
  mode            TEXT NOT NULL CHECK (mode IN ('auto','inferred','backfilled','manual')),
  actor_type      TEXT NOT NULL CHECK (actor_type IN ('human','system')),
  actor_id        TEXT,
  reason_code     TEXT,
  notes           TEXT CHECK (notes IS NULL OR length(notes) BETWEEN 1 AND 300),
  source_event_id TEXT,
  occurred_at     TEXT NOT NULL,
  recorded_at     TEXT NOT NULL,
  CHECK (
    (mode = 'manual' AND actor_type = 'human' AND actor_id IS NOT NULL AND reason_code IS NOT NULL)
    OR (mode <> 'manual' AND actor_type = 'system' AND source_event_id IS NOT NULL)
  ),
  UNIQUE (opportunity_id, source_event_id, to_stage)
);
CREATE INDEX opportunity_stage_history_opportunity ON opportunity_stage_history (opportunity_id, occurred_at);
CREATE TRIGGER opportunity_stage_history_no_update BEFORE UPDATE ON opportunity_stage_history
BEGIN SELECT RAISE(ABORT, 'a stage history entry never changes'); END;
CREATE TRIGGER opportunity_stage_history_no_delete BEFORE DELETE ON opportunity_stage_history
BEGIN SELECT RAISE(ABORT, 'a stage history entry cannot be deleted'); END;

CREATE TABLE opportunity_value (
  id             TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL REFERENCES opportunity (id),
  amount_minor   INTEGER NOT NULL CHECK (typeof(amount_minor) = 'integer' AND amount_minor >= 0),
  currency       TEXT NOT NULL CHECK (length(currency) = 3 AND currency NOT GLOB '*[^A-Z]*'),
  evidence_kind  TEXT NOT NULL CHECK (evidence_kind IN ('qualification_evidence','buyer_statement','reply_extract')),
  evidence_id    TEXT NOT NULL CHECK (length(evidence_id) >= 1),
  note           TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 300),
  recorded_by    TEXT NOT NULL,
  recorded_at    TEXT NOT NULL
);
CREATE INDEX opportunity_value_opportunity ON opportunity_value (opportunity_id, recorded_at);
CREATE TRIGGER opportunity_value_no_update BEFORE UPDATE ON opportunity_value
BEGIN SELECT RAISE(ABORT, 'a value version never changes'); END;
CREATE TRIGGER opportunity_value_no_delete BEFORE DELETE ON opportunity_value
BEGIN SELECT RAISE(ABORT, 'a value version cannot be deleted'); END;

CREATE TABLE outcome (
  id                TEXT PRIMARY KEY,
  opportunity_id    TEXT NOT NULL REFERENCES opportunity (id),
  result            TEXT NOT NULL CHECK (result IN ('won','lost','deferred','disqualified')),
  reason_code       TEXT NOT NULL CHECK (length(reason_code) >= 1),
  notes             TEXT CHECK (notes IS NULL OR length(notes) BETWEEN 1 AND 300),
  offer_key         TEXT,
  paid_type_key     TEXT,
  hypotheses_json   TEXT NOT NULL CHECK (json_valid(hypotheses_json) AND json_type(hypotheses_json) = 'array'),
  revisit_on        TEXT,
  corrects_id       TEXT REFERENCES outcome (id),
  correction_reason TEXT CHECK (correction_reason IS NULL OR length(correction_reason) BETWEEN 1 AND 300),
  recorded_by       TEXT NOT NULL,
  recorded_at       TEXT NOT NULL,
  CHECK (revisit_on IS NULL OR result = 'deferred'),
  CHECK ((corrects_id IS NULL) = (correction_reason IS NULL))
);
CREATE INDEX outcome_opportunity ON outcome (opportunity_id);
CREATE TRIGGER outcome_no_update BEFORE UPDATE ON outcome
BEGIN SELECT RAISE(ABORT, 'an outcome never changes'); END;
CREATE TRIGGER outcome_no_delete BEFORE DELETE ON outcome
BEGIN SELECT RAISE(ABORT, 'an outcome cannot be deleted'); END;

CREATE TABLE feedback (
  id                 TEXT PRIMARY KEY,
  opportunity_id     TEXT REFERENCES opportunity (id),
  subject_kind       TEXT NOT NULL CHECK (subject_kind IN ('offer','workshop','proposal','outcome')),
  subject_id         TEXT NOT NULL CHECK (length(subject_id) >= 1),
  source             TEXT NOT NULL CHECK (source IN ('buyer_statement','internal_observation')),
  evidence_status    TEXT NOT NULL CHECK (evidence_status IN ('buyer_confirmed','observed')),
  summary            TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 500),
  evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json) AND json_type(evidence_refs_json) = 'array'),
  recorded_by        TEXT NOT NULL,
  recorded_at        TEXT NOT NULL,
  CHECK (evidence_status <> 'buyer_confirmed'
    OR (source = 'buyer_statement' AND json_array_length(evidence_refs_json) >= 1))
);
CREATE INDEX feedback_opportunity ON feedback (opportunity_id);
CREATE TRIGGER feedback_no_update BEFORE UPDATE ON feedback
BEGIN SELECT RAISE(ABORT, 'feedback never changes'); END;
CREATE TRIGGER feedback_no_delete BEFORE DELETE ON feedback
BEGIN SELECT RAISE(ABORT, 'feedback cannot be deleted'); END;

CREATE TABLE qualification_event (
  id               TEXT PRIMARY KEY,
  opportunity_id   TEXT NOT NULL REFERENCES opportunity (id),
  qualification_id TEXT NOT NULL,
  item             TEXT NOT NULL CHECK (length(item) >= 1),
  old_status       TEXT,
  new_status       TEXT NOT NULL CHECK (length(new_status) >= 1),
  source_kind      TEXT NOT NULL CHECK (length(source_kind) >= 1),
  source_id        TEXT NOT NULL CHECK (length(source_id) >= 1),
  source_event_id  TEXT NOT NULL UNIQUE,
  occurred_at      TEXT NOT NULL
);
CREATE INDEX qualification_event_opportunity ON qualification_event (opportunity_id, occurred_at);
CREATE TRIGGER qualification_event_no_update BEFORE UPDATE ON qualification_event
BEGIN SELECT RAISE(ABORT, 'a qualification event never changes'); END;
CREATE TRIGGER qualification_event_no_delete BEFORE DELETE ON qualification_event
BEGIN SELECT RAISE(ABORT, 'a qualification event cannot be deleted'); END;

CREATE TABLE opportunity_cursor (
  name             TEXT PRIMARY KEY,
  last_occurred_at TEXT NOT NULL,
  last_event_id    TEXT NOT NULL,
  go_live_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
-- Events before `go_live_at` are written with mode `backfilled`.
INSERT INTO opportunity_cursor (name, last_occurred_at, last_event_id, go_live_at, updated_at)
VALUES ('outbox', '1970-01-01T00:00:00.000Z', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  '1970-01-01T00:00:00.000Z');

CREATE TABLE crm_link (
  opportunity_id TEXT PRIMARY KEY REFERENCES opportunity (id),
  crm_ref        TEXT NOT NULL CHECK (length(crm_ref) >= 1),
  updated_at     TEXT NOT NULL
);

CREATE TABLE crm_push (
  id              TEXT PRIMARY KEY,
  opportunity_id  TEXT NOT NULL REFERENCES opportunity (id),
  change_id       TEXT NOT NULL UNIQUE,
  payload_json    TEXT NOT NULL CHECK (json_valid(payload_json)),
  state           TEXT NOT NULL CHECK (state IN ('pending','sent','failed')),
  attempts        INTEGER NOT NULL CHECK (attempts >= 0),
  last_error      TEXT,
  next_attempt_at TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX crm_push_state ON crm_push (state, next_attempt_at);
CREATE INDEX crm_push_opportunity ON crm_push (opportunity_id, created_at);

CREATE TABLE experiment (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 1 AND 80),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  hypothesis  TEXT NOT NULL CHECK (length(hypothesis) BETWEEN 1 AND 500),
  design_json TEXT NOT NULL CHECK (json_valid(design_json)),
  pass_bar_json TEXT NOT NULL CHECK (json_valid(pass_bar_json)),
  started_on  TEXT,
  ends_on     TEXT,
  state       TEXT NOT NULL CHECK (state IN ('draft','running','awaiting_decision','decided')),
  version_no  INTEGER NOT NULL CHECK (version_no >= 1),
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
-- After the contact phase starts (the experiment is no longer a draft), a change to the design, the pass bar or
-- the end date needs an `experiment_revision` with the next version number, written in the same transaction.
CREATE TRIGGER experiment_needs_revision BEFORE UPDATE ON experiment
WHEN OLD.state <> 'draft' AND (NEW.design_json IS NOT OLD.design_json OR NEW.pass_bar_json IS NOT OLD.pass_bar_json
  OR NEW.ends_on IS NOT OLD.ends_on)
  AND (NEW.version_no <> OLD.version_no + 1
    OR NOT EXISTS (SELECT 1 FROM experiment_revision r WHERE r.experiment_id = OLD.id AND r.version_no = NEW.version_no))
BEGIN SELECT RAISE(ABORT, 'a change after the contact phase starts needs a revision with the next version'); END;
CREATE TRIGGER experiment_no_delete BEFORE DELETE ON experiment
BEGIN SELECT RAISE(ABORT, 'an experiment cannot be deleted'); END;

CREATE TABLE experiment_revision (
  id            TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiment (id),
  version_no    INTEGER NOT NULL CHECK (version_no >= 2),
  before_json   TEXT NOT NULL CHECK (json_valid(before_json)),
  after_json    TEXT NOT NULL CHECK (json_valid(after_json)),
  reason        TEXT NOT NULL CHECK (length(reason) BETWEEN 10 AND 300),
  revised_by    TEXT NOT NULL,
  revised_at    TEXT NOT NULL,
  UNIQUE (experiment_id, version_no)
);
CREATE TRIGGER experiment_revision_no_update BEFORE UPDATE ON experiment_revision
BEGIN SELECT RAISE(ABORT, 'a revision never changes'); END;
CREATE TRIGGER experiment_revision_no_delete BEFORE DELETE ON experiment_revision
BEGIN SELECT RAISE(ABORT, 'a revision cannot be deleted'); END;

CREATE TABLE experiment_cohort_member (
  id             TEXT PRIMARY KEY,
  experiment_id  TEXT NOT NULL REFERENCES experiment (id),
  account_id     TEXT NOT NULL REFERENCES account (id),
  contact_id     TEXT,
  added_by       TEXT NOT NULL,
  added_at       TEXT NOT NULL,
  removed_at     TEXT,
  removed_reason TEXT CHECK (removed_reason IS NULL OR length(removed_reason) BETWEEN 1 AND 300),
  CHECK ((removed_at IS NULL) = (removed_reason IS NULL))
);
-- Unique (experiment, account, contact); a missing contact counts as one value.
CREATE UNIQUE INDEX experiment_cohort_unique ON experiment_cohort_member (experiment_id, account_id, coalesce(contact_id, ''));
CREATE TRIGGER experiment_cohort_fixed BEFORE UPDATE ON experiment_cohort_member
WHEN NEW.id IS NOT OLD.id OR NEW.experiment_id IS NOT OLD.experiment_id OR NEW.account_id IS NOT OLD.account_id
  OR NEW.contact_id IS NOT OLD.contact_id OR NEW.added_by IS NOT OLD.added_by OR NEW.added_at IS NOT OLD.added_at
BEGIN SELECT RAISE(ABORT, 'only the removal may change'); END;
CREATE TRIGGER experiment_cohort_no_delete BEFORE DELETE ON experiment_cohort_member
BEGIN SELECT RAISE(ABORT, 'a cohort member cannot be deleted'); END;

CREATE TABLE experiment_observation (
  id            TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiment (id),
  kind          TEXT NOT NULL CHECK (kind IN ('note','contact_attempt')),
  account_id    TEXT,
  contact_id    TEXT,
  channel       TEXT CHECK (channel IS NULL OR channel IN ('phone','meeting','other')),
  text          TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  observed_on   TEXT NOT NULL,
  recorded_by   TEXT NOT NULL,
  recorded_at   TEXT NOT NULL
);
CREATE INDEX experiment_observation_experiment ON experiment_observation (experiment_id, observed_on);
CREATE TRIGGER experiment_observation_no_update BEFORE UPDATE ON experiment_observation
BEGIN SELECT RAISE(ABORT, 'an observation never changes'); END;
CREATE TRIGGER experiment_observation_no_delete BEFORE DELETE ON experiment_observation
BEGIN SELECT RAISE(ABORT, 'an observation cannot be deleted'); END;

CREATE TABLE experiment_decision (
  id            TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiment (id),
  decision      TEXT NOT NULL CHECK (decision IN ('pass','fail','inconclusive','extend')),
  rationale     TEXT NOT NULL CHECK (length(rationale) BETWEEN 10 AND 1000),
  fallback      TEXT CHECK (fallback IS NULL OR fallback IN ('prioritise_offer6_icp2','benchmark_or_program_scoping')),
  counts_json   TEXT NOT NULL CHECK (json_valid(counts_json)),
  new_ends_on   TEXT,
  decided_by    TEXT NOT NULL,
  decided_at    TEXT NOT NULL,
  CHECK ((decision = 'extend') = (new_ends_on IS NOT NULL))
);
CREATE INDEX experiment_decision_experiment ON experiment_decision (experiment_id, decided_at);
-- Defence in depth behind the pure `canDecide`: a pass is refused unless every kept criterion is met.
CREATE TRIGGER experiment_decision_pass_needs_met BEFORE INSERT ON experiment_decision
WHEN NEW.decision = 'pass' AND (
  coalesce(json_array_length(NEW.counts_json, '$.criteria'), 0) = 0
  OR EXISTS (SELECT 1 FROM json_each(NEW.counts_json, '$.criteria') WHERE json_extract(value, '$.state') IS NOT 'met'))
BEGIN SELECT RAISE(ABORT, 'a pass needs every criterion met'); END;
CREATE TRIGGER experiment_decision_no_update BEFORE UPDATE ON experiment_decision
BEGIN SELECT RAISE(ABORT, 'a decision never changes'); END;
CREATE TRIGGER experiment_decision_no_delete BEFORE DELETE ON experiment_decision
BEGIN SELECT RAISE(ABORT, 'a decision cannot be deleted'); END;

CREATE TABLE analytics_fact (
  id              TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 60),
  account_id      TEXT NOT NULL CHECK (length(account_id) >= 1),
  offer_key       TEXT,
  subject_id      TEXT,
  contact_id      TEXT,
  occurred_at     TEXT NOT NULL,
  source_event_id TEXT NOT NULL CHECK (length(source_event_id) >= 1),
  details_json    TEXT NOT NULL CHECK (json_valid(details_json)),
  ingested_at     TEXT NOT NULL,
  UNIQUE (source_event_id, kind, subject_id)
);
CREATE INDEX analytics_fact_kind ON analytics_fact (kind, occurred_at);
CREATE INDEX analytics_fact_account ON analytics_fact (account_id, kind);
CREATE TRIGGER analytics_fact_no_update BEFORE UPDATE ON analytics_fact
BEGIN SELECT RAISE(ABORT, 'a fact never changes'); END;
CREATE TRIGGER analytics_fact_no_delete BEFORE DELETE ON analytics_fact
BEGIN SELECT RAISE(ABORT, 'a fact cannot be deleted'); END;

CREATE TABLE analytics_account (
  account_id TEXT PRIMARY KEY,
  icp_key    TEXT,
  fit_status TEXT NOT NULL CHECK (length(fit_status) >= 1),
  updated_at TEXT NOT NULL
);

CREATE TABLE analytics_cursor (
  name             TEXT PRIMARY KEY,
  last_occurred_at TEXT NOT NULL,
  last_event_id    TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
INSERT INTO analytics_cursor (name, last_occurred_at, last_event_id, updated_at)
VALUES ('outbox', '1970-01-01T00:00:00.000Z', '', '1970-01-01T00:00:00.000Z');

CREATE TABLE kpi_target (
  id          TEXT PRIMARY KEY,
  kpi_key     TEXT NOT NULL CHECK (length(kpi_key) BETWEEN 1 AND 80),
  version_no  INTEGER NOT NULL CHECK (version_no >= 1),
  value       REAL NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('hypothesis','measured','replaced')),
  source      TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 100),
  note        TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 300),
  reviewed_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  UNIQUE (kpi_key, version_no)
);
CREATE TRIGGER kpi_target_no_update BEFORE UPDATE ON kpi_target
BEGIN SELECT RAISE(ABORT, 'a target version never changes'); END;
CREATE TRIGGER kpi_target_no_delete BEFORE DELETE ON kpi_target
BEGIN SELECT RAISE(ABORT, 'a target version cannot be deleted'); END;

CREATE TABLE saved_report (
  id            TEXT PRIMARY KEY,
  report_key    TEXT NOT NULL CHECK (length(report_key) BETWEEN 1 AND 60),
  name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  owner_user_id TEXT,
  filters_json  TEXT NOT NULL CHECK (json_valid(filters_json)),
  created_at    TEXT NOT NULL
);
CREATE INDEX saved_report_owner ON saved_report (owner_user_id);
-- A saved report is never changed or deleted; a copy is a new row, and the system rows stay as seeded.
CREATE TRIGGER saved_report_no_update BEFORE UPDATE ON saved_report
BEGIN SELECT RAISE(ABORT, 'a saved report never changes'); END;
CREATE TRIGGER saved_report_no_delete BEFORE DELETE ON saved_report
BEGIN SELECT RAISE(ABORT, 'a saved report cannot be deleted'); END;

-- Views over the ledger and the account table only: one row per account and step, with the step's first time.
CREATE VIEW v_funnel_offer1 AS
SELECT account_id,
  CASE kind
    WHEN 'message_sent' THEN 'invited' WHEN 'invite_accepted' THEN 'invited'
    WHEN 'offer_requested' THEN 'requested' WHEN 'workshop_booked' THEN 'booked'
    WHEN 'workshop_held' THEN 'held' WHEN 'findings_delay_owner' THEN 'delay_owner'
    WHEN 'economic_buyer_identified' THEN 'economic_buyer' WHEN 'funding_path_confirmed' THEN 'funding_path'
    WHEN 'scope_requested' THEN 'scoping' WHEN 'scoping_call' THEN 'scoping'
    WHEN 'proposal_sent' THEN 'proposal' WHEN 'outcome_won' THEN 'won'
  END AS step,
  MIN(occurred_at) AS first_at
FROM analytics_fact
WHERE offer_key = 'offer-1' AND kind IN ('message_sent','invite_accepted','offer_requested','workshop_booked',
  'workshop_held','findings_delay_owner','economic_buyer_identified','funding_path_confirmed','scope_requested',
  'scoping_call','proposal_sent','outcome_won')
GROUP BY account_id, step;

CREATE VIEW v_funnel_offer6 AS
SELECT account_id,
  CASE kind
    WHEN 'message_sent' THEN 'invited' WHEN 'invite_accepted' THEN 'invited'
    WHEN 'offer_requested' THEN 'requested' WHEN 'workshop_booked' THEN 'booked'
    WHEN 'workshop_held' THEN 'held' WHEN 'findings_recorded' THEN 'go_no_go'
    WHEN 'sql_met' THEN 'sql_met' WHEN 'scope_requested' THEN 'scoping' WHEN 'scoping_call' THEN 'scoping'
    WHEN 'proposal_sent' THEN 'proposal' WHEN 'outcome_won' THEN 'won'
  END AS step,
  MIN(occurred_at) AS first_at
FROM analytics_fact
WHERE offer_key = 'offer-6' AND kind IN ('message_sent','invite_accepted','offer_requested','workshop_booked',
  'workshop_held','findings_recorded','sql_met','scope_requested','scoping_call','proposal_sent','outcome_won')
GROUP BY account_id, step;

-- Offer 5: a download is never qualified. A later request is counted once here, from its own fact; it is also
-- counted in its own offer's funnel. `routed` is a recommendation after the download.
CREATE VIEW v_funnel_offer5 AS
SELECT account_id, 'downloaded' AS step, MIN(occurred_at) AS first_at
FROM analytics_fact WHERE kind = 'lead_magnet_downloaded' GROUP BY account_id
UNION ALL
SELECT f.account_id, 'routed', MIN(f.occurred_at)
FROM analytics_fact f
WHERE f.kind = 'offer_recommended' AND EXISTS (
  SELECT 1 FROM analytics_fact d WHERE d.account_id = f.account_id AND d.kind = 'lead_magnet_downloaded'
    AND d.occurred_at <= f.occurred_at)
GROUP BY f.account_id
UNION ALL
SELECT f.account_id, 'requested', MIN(f.occurred_at)
FROM analytics_fact f
WHERE f.kind = 'offer_requested' AND EXISTS (
  SELECT 1 FROM analytics_fact d WHERE d.account_id = f.account_id AND d.kind = 'lead_magnet_downloaded'
    AND d.occurred_at <= f.occurred_at)
GROUP BY f.account_id
UNION ALL
SELECT f.account_id, 'held', MIN(f.occurred_at)
FROM analytics_fact f
WHERE f.kind = 'workshop_held' AND EXISTS (
  SELECT 1 FROM analytics_fact d WHERE d.account_id = f.account_id AND d.kind = 'lead_magnet_downloaded'
    AND d.occurred_at <= f.occurred_at)
GROUP BY f.account_id;

CREATE VIEW v_pipeline_stage AS
SELECT subject_id AS opportunity_id, account_id, json_extract(details_json, '$.to_stage') AS step,
  MIN(occurred_at) AS first_at
FROM analytics_fact
WHERE kind = 'stage_changed' AND subject_id IS NOT NULL
GROUP BY subject_id, account_id, step;
