-- Interim SQLite migration (ADR-015), feature 001 convergence task T129 (FR-053, SC-014). AI invocation
-- records stay append-only, except that the audited retention purge may remove rows older than the
-- retention period. It opens a window here for the length of its transaction, as audit retention does.

CREATE TABLE ai_invocation_retention_window (
  before_at TEXT NOT NULL
);

DROP TRIGGER ai_invocation_no_delete;
CREATE TRIGGER ai_invocation_no_delete BEFORE DELETE ON ai_invocation
WHEN NOT EXISTS (
  SELECT 1 FROM ai_invocation_retention_window w WHERE OLD.occurred_at < w.before_at
)
BEGIN SELECT RAISE(ABORT, 'ai_invocation is append-only'); END;
