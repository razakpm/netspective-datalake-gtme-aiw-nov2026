import { OFFER1_EXPERIMENT } from "@gtm/domain";
import type { Tx } from "../sqlite/database.js";

// Feature 012 reference seeds (research R-07, R-10, R-11). Every number and name is a labelled hypothesis
// (open question #61). Idempotent: the append-only tables are only ever inserted with INSERT OR IGNORE.

const SEEDED_AT = "2026-12-04T00:00:00.000Z";

/** The three source targets of the guardrails (hypotheses until measured). */
const TARGETS = [
  { key: "offer1.booked_to_held", value: 70 },
  { key: "offer1.held_to_scoping", value: 30 },
  { key: "offer1.request_to_held", value: 60 },
] as const;

/** The eight system reports, one per learning question. Their definitions live in the pure domain code. */
const REPORTS = [
  ["icp_to_scoping", "ICP match to scoping"],
  ["hypotheses_verdicts", "Hypotheses validated and rejected"],
  ["signals_before_held", "Signals before a held session"],
  ["loss_defer_reasons", "Loss and deferral reasons"],
  ["time_in_stage", "Time in stage"],
  ["cost_per_held_session", "Cost per held session"],
  ["targets_vs_actuals", "Targets and actuals"],
  ["nba_to_sessions", "Next best actions to sessions"],
] as const;

export function seedFeature012(tx: Tx): void {
  tx.prepare(
    `INSERT OR IGNORE INTO experiment (id, key, name, hypothesis, design_json, pass_bar_json, started_on, ends_on,
       state, version_no, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,NULL,NULL,'draft',1,'system',?,?)`,
  ).run(
    `experiment-${OFFER1_EXPERIMENT.key}`,
    OFFER1_EXPERIMENT.key,
    OFFER1_EXPERIMENT.name,
    OFFER1_EXPERIMENT.hypothesis,
    JSON.stringify(OFFER1_EXPERIMENT.design),
    JSON.stringify(OFFER1_EXPERIMENT.passBar),
    SEEDED_AT,
    SEEDED_AT,
  );
  const target = tx.prepare(
    `INSERT OR IGNORE INTO kpi_target (id, kpi_key, version_no, value, status, source, note, reviewed_at,
       recorded_by, recorded_at)
     VALUES (?,?,1,?,'hypothesis','guardrails',NULL,?,'system',?)`,
  );
  for (const t of TARGETS)
    target.run(`kpi-target-${t.key}-1`, t.key, t.value, SEEDED_AT, SEEDED_AT);
  const report = tx.prepare(
    `INSERT OR IGNORE INTO saved_report (id, report_key, name, owner_user_id, filters_json, created_at)
     VALUES (?,?,?,NULL,'{}',?)`,
  );
  for (const [key, name] of REPORTS) report.run(`report-${key}`, key, name, SEEDED_AT);
}
