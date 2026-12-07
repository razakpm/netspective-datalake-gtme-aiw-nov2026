import { describe, expect, it } from "vitest";
import { ExperimentDesignSchema, OFFER1_EXPERIMENT, PassBarSchema } from "@gtm/domain";
import { migrate, seedReference, SqliteDatabase } from "../src/index.js";

// Feature 012 seeds (task T008, research R-07, R-10, R-11): all hypotheses (open question #61), idempotent.
function seeded(times = 1) {
  const db = new SqliteDatabase();
  migrate(db);
  for (let i = 0; i < times; i++) db.transaction((tx) => seedReference(tx));
  return db;
}

describe("feature 012 seed", () => {
  it("seeds the Offer 1 two-week validation as a draft with labelled hypotheses", () => {
    const row = seeded().raw.prepare("SELECT * FROM experiment").get() as Record<string, string>;
    expect(row).toMatchObject({
      key: "offer1-two-week-validation",
      state: "draft",
      started_on: null,
      ends_on: null,
      version_no: 1,
    });
    const design = ExperimentDesignSchema.parse(JSON.parse(row["design_json"]!));
    const passBar = PassBarSchema.parse(JSON.parse(row["pass_bar_json"]!));
    expect(design).toEqual(OFFER1_EXPERIMENT.design);
    expect(passBar.criteria.map((c) => [c.key, c.threshold, c.status])).toEqual([
      ["sessions_held", 5, "hypothesis"],
      ["delay_and_owner", 3, "hypothesis"],
      ["agree_to_scoping", 2, "hypothesis"],
      ["funding_path", 1, "hypothesis"],
    ]);
    expect(design.interviewScript.text).toBe("Buyer Review question set — input required");
  });
  it("seeds the three source targets as hypotheses from the guardrails", () => {
    const rows = seeded()
      .raw.prepare(
        "SELECT kpi_key, version_no, value, status, source FROM kpi_target ORDER BY kpi_key",
      )
      .all();
    expect(rows).toEqual([
      {
        kpi_key: "offer1.booked_to_held",
        version_no: 1,
        value: 70,
        status: "hypothesis",
        source: "guardrails",
      },
      {
        kpi_key: "offer1.held_to_scoping",
        version_no: 1,
        value: 30,
        status: "hypothesis",
        source: "guardrails",
      },
      {
        kpi_key: "offer1.request_to_held",
        version_no: 1,
        value: 60,
        status: "hypothesis",
        source: "guardrails",
      },
    ]);
  });
  it("seeds the eight system reports with no owner", () => {
    const rows = seeded()
      .raw.prepare("SELECT report_key, owner_user_id FROM saved_report ORDER BY report_key")
      .all() as { report_key: string; owner_user_id: string | null }[];
    expect(rows.map((r) => r.report_key)).toEqual([
      "cost_per_held_session",
      "hypotheses_verdicts",
      "icp_to_scoping",
      "loss_defer_reasons",
      "nba_to_sessions",
      "signals_before_held",
      "targets_vs_actuals",
      "time_in_stage",
    ]);
    expect(rows.every((r) => r.owner_user_id === null)).toBe(true);
  });
  it("is idempotent", () => {
    const db = seeded(3);
    for (const [t, n] of [
      ["experiment", 1],
      ["kpi_target", 3],
      ["saved_report", 8],
    ] as const) {
      expect((db.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n).toBe(n);
    }
  });
});
