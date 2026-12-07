import { describe, expect, it } from "vitest";
import { REPORTS, REPORT_KEYS, shapeReport, type FigureLike } from "../../src/analytics/index.js";

// Feature 012 (FR-031, research R-11): one report per learning question. Pure: a report names the KPI groups it runs
// and shapes their figures into rows; nothing is computed here that the KPIs do not already say.
const fig = (key: string, value: number | null, over: Partial<FigureLike> = {}): FigureLike => ({
  key,
  label: key,
  value,
  display: value === null ? "no_data" : "value",
  unit: "count",
  target: null,
  ...over,
});

describe("report definitions", () => {
  it("has the eight reports of the learning questions, each with a question and columns", () => {
    expect(REPORT_KEYS).toEqual([
      "icp_to_scoping",
      "hypotheses_verdicts",
      "signals_before_held",
      "loss_defer_reasons",
      "time_in_stage",
      "cost_per_held_session",
      "targets_vs_actuals",
      "nba_to_sessions",
    ]);
    for (const k of REPORT_KEYS) {
      expect(REPORTS[k].question.endsWith("?")).toBe(true);
      expect(REPORTS[k].columns.length).toBeGreaterThan(1);
      expect(REPORTS[k].name.length).toBeGreaterThan(0);
    }
  });
  it("names the KPI groups each report runs", () => {
    expect(REPORTS.icp_to_scoping.groups).toEqual(["icp_acquisition", "offer1", "offer6"]);
    expect(REPORTS.loss_defer_reasons.groups).toEqual(["pipeline"]);
    expect(REPORTS.time_in_stage.groups).toEqual(["pipeline"]);
    expect(REPORTS.cost_per_held_session.groups).toEqual(["operations"]);
    expect(REPORTS.targets_vs_actuals.groups).toEqual(["offer1", "offer6", "offer5"]);
    expect(REPORTS.hypotheses_verdicts.groups).toEqual(["icp_acquisition"]);
  });
});

describe("shapeReport", () => {
  it("loss_defer_reasons: the reasons sum to the number of lost and deferred opportunities", () => {
    const pipeline = [
      fig("pipeline.closed.lost", 5),
      fig("pipeline.closed.lost.no_budget", 3),
      fig("pipeline.closed.lost.timing", 2),
      fig("pipeline.closed.deferred", 4),
      fig("pipeline.closed.deferred.no_economic_buyer", 4),
      fig("pipeline.closed.won", 1),
      fig("pipeline.closed.won.scope_agreed", 1),
    ];
    const rows = shapeReport("loss_defer_reasons", { pipeline });
    expect(rows).toEqual([
      { result: "lost", reason: "no_budget", opportunities: 3 },
      { result: "lost", reason: "timing", opportunities: 2 },
      { result: "deferred", reason: "no_economic_buyer", opportunities: 4 },
    ]);
    expect(rows.reduce((a, r) => a + (r["opportunities"] as number), 0)).toBe(5 + 4);
  });
  it("time_in_stage: one row per stage with the median days, or no data", () => {
    const rows = shapeReport("time_in_stage", {
      pipeline: [
        fig("pipeline.days_in.engaged", 3.5, { unit: "days" }),
        fig("pipeline.days_in.scoping", null, { unit: "days" }),
        fig("pipeline.open.engaged", 2),
      ],
    });
    expect(rows).toEqual([
      { stage: "engaged", median_days: 3.5 },
      { stage: "scoping", median_days: null },
    ]);
  });
  it("cost_per_held_session: the cost and hours per held session", () => {
    const rows = shapeReport("cost_per_held_session", {
      operations: [
        fig("operations.ai_cost_per_held", 1200, { unit: "cost_micros" }),
        fig("operations.engineer_hours_per_held", 5, { unit: "hours" }),
        fig("operations.held_sessions", 3),
      ],
    });
    expect(rows).toEqual([
      { measure: "AI and research cost per held session", value: 1200, unit: "cost_micros" },
      { measure: "Engineer hours per held session", value: 5, unit: "hours" },
      { measure: "Held sessions", value: 3, unit: "count" },
    ]);
  });
  it("targets_vs_actuals: each conversion with a target beside its actual, and 'to be provided' otherwise", () => {
    const rows = shapeReport("targets_vs_actuals", {
      offer1: [
        fig("offer1.booked_to_held", 80, {
          unit: "percent",
          target: { value: 70, status: "hypothesis", reviewedAt: "2026-12-04T00:00:00.000Z" },
        }),
        fig("offer1.held_to_delay_owner", 50, { unit: "percent" }),
        fig("offer1.requested", 9),
      ],
      offer6: [],
      offer5: [],
    });
    expect(rows).toEqual([
      {
        kpi: "offer1.booked_to_held",
        actual: 80,
        target: 70,
        status: "hypothesis",
        reviewed_at: "2026-12-04T00:00:00.000Z",
      },
      {
        kpi: "offer1.held_to_delay_owner",
        actual: 50,
        target: null,
        status: "to be provided",
        reviewed_at: null,
      },
    ]);
  });
  it("icp_to_scoping: the steps from ICP match to scoping for each offer", () => {
    const rows = shapeReport("icp_to_scoping", {
      icp_acquisition: [fig("acquisition.icp_matched", 8)],
      offer1: [fig("offer1.requested", 5), fig("offer1.held", 3), fig("offer1.scoping", 1)],
      offer6: [fig("offer6.requested", 2), fig("offer6.held", 1), fig("offer6.scoping", 0)],
    });
    expect(rows).toEqual([
      { step: "ICP matched", offer: "all", accounts: 8 },
      { step: "Requested", offer: "offer-1", accounts: 5 },
      { step: "Held", offer: "offer-1", accounts: 3 },
      { step: "Scoping", offer: "offer-1", accounts: 1 },
      { step: "Requested", offer: "offer-6", accounts: 2 },
      { step: "Held", offer: "offer-6", accounts: 1 },
      { step: "Scoping", offer: "offer-6", accounts: 0 },
    ]);
  });
  it("hypotheses_verdicts, signals_before_held and nba_to_sessions shape the data they are given", () => {
    expect(
      shapeReport(
        "hypotheses_verdicts",
        {},
        {
          hypothesisVerdicts: [
            { status: "validated", count: 3 },
            { status: "rejected", count: 1 },
          ],
        },
      ),
    ).toEqual([
      { verdict: "validated", hypotheses: 3 },
      { verdict: "rejected", hypotheses: 1 },
    ]);
    expect(
      shapeReport(
        "signals_before_held",
        {},
        {
          signalsBeforeHeld: [
            { workshopId: "w1", accountId: "a1", sessionDate: "2026-12-05", signals: 4 },
          ],
        },
      ),
    ).toEqual([
      { workshop: "w1", account: "a1", session_date: "2026-12-05", approved_signals_before: 4 },
    ]);
    expect(
      shapeReport("nba_to_sessions", {}, { nbaToSessions: { accepted: 6, requested: 4, held: 2 } }),
    ).toEqual([
      { step: "Invitations accepted", accounts: 6 },
      { step: "Session requested", accounts: 4 },
      { step: "Session held", accounts: 2 },
    ]);
  });
  it("is identical on repeat and empty for a report with no input", () => {
    const g = { pipeline: [fig("pipeline.closed.lost", 1), fig("pipeline.closed.lost.timing", 1)] };
    expect(shapeReport("loss_defer_reasons", g)).toEqual(shapeReport("loss_defer_reasons", g));
    expect(shapeReport("time_in_stage", {})).toEqual([]);
    expect(shapeReport("hypotheses_verdicts", {})).toEqual([]);
  });
});
