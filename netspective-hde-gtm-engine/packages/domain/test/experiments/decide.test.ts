import { describe, expect, it } from "vitest";
import {
  OFFER1_EXPERIMENT,
  canDecide,
  countCriteria,
  derivedExperimentState,
  evaluatePassBar,
} from "../../src/experiments/index.js";
import { heldSessions } from "./snapshot.js";

// Feature 012 (FR-015, FR-016, SC-002, research R-07): a decision is a person's, and "pass" has no override.
const evaluation = (s = heldSessions(4)) =>
  evaluatePassBar(countCriteria(s), OFFER1_EXPERIMENT.passBar);
const met = {
  ...evaluation(),
  allMet: true,
  anyNotMet: false,
  anyIncomplete: false,
  criteria: evaluation().criteria.map((c) => ({ ...c, state: "met" as const })),
};
const incomplete = {
  ...met,
  allMet: false,
  anyIncomplete: true,
  criteria: met.criteria.map((c, i) => (i === 1 ? { ...c, state: "incomplete" as const } : c)),
};
const human = { type: "human" as const };

describe("canDecide", () => {
  it("refuses pass unless every criterion is met, with no override", () => {
    expect(canDecide({ decision: "pass" }, evaluation(), human)).toEqual({
      ok: false,
      code: "pass_bar_not_met",
    });
    expect(canDecide({ decision: "pass" }, incomplete, human)).toEqual({
      ok: false,
      code: "pass_bar_incomplete",
    });
    expect(canDecide({ decision: "pass", override: true } as never, evaluation(), human)).toEqual({
      ok: false,
      code: "pass_bar_not_met",
    });
    expect(canDecide({ decision: "pass" }, met, human)).toEqual({ ok: true });
  });
  it("prefers not met over incomplete when both are present", () => {
    const both = {
      ...incomplete,
      anyNotMet: true,
      criteria: incomplete.criteria.map((c, i) =>
        i === 0 ? { ...c, state: "not_met" as const } : c,
      ),
    };
    expect(canDecide({ decision: "pass" }, both, human)).toEqual({
      ok: false,
      code: "pass_bar_not_met",
    });
  });
  it("allows fail, inconclusive and extend whatever the evaluation", () => {
    for (const decision of ["fail", "inconclusive"] as const) {
      expect(canDecide({ decision }, evaluation(), human)).toEqual({ ok: true });
      expect(canDecide({ decision }, incomplete, human)).toEqual({ ok: true });
    }
    expect(canDecide({ decision: "extend", newEndsOn: "2026-12-30" }, evaluation(), human)).toEqual(
      { ok: true },
    );
  });
  it("needs a new end date to extend", () => {
    expect(canDecide({ decision: "extend" }, evaluation(), human)).toEqual({
      ok: false,
      code: "end_date_required",
    });
    expect(canDecide({ decision: "extend", newEndsOn: "" }, evaluation(), human)).toEqual({
      ok: false,
      code: "end_date_required",
    });
    expect(canDecide({ decision: "fail", newEndsOn: "2026-12-30" }, evaluation(), human)).toEqual({
      ok: false,
      code: "end_date_not_allowed",
    });
  });
  it("refuses AI and system actors every decision, before any other check", () => {
    for (const type of ["ai", "system"] as const) {
      for (const decision of ["pass", "fail", "inconclusive", "extend"] as const) {
        expect(canDecide({ decision }, met, { type })).toEqual({
          ok: false,
          code: "human_required",
        });
      }
    }
  });
  it("refuses an unknown decision or fallback", () => {
    expect(canDecide({ decision: "approve" as never }, met, human)).toEqual({
      ok: false,
      code: "decision_unknown",
    });
    expect(
      canDecide({ decision: "fail", fallback: "give_up" as never }, evaluation(), human),
    ).toEqual({
      ok: false,
      code: "fallback_unknown",
    });
    expect(
      canDecide({ decision: "fail", fallback: "prioritise_offer6_icp2" }, evaluation(), human),
    ).toEqual({ ok: true });
    expect(
      canDecide(
        { decision: "inconclusive", fallback: "benchmark_or_program_scoping" },
        evaluation(),
        human,
      ),
    ).toEqual({
      ok: true,
    });
  });
});

describe("derivedExperimentState", () => {
  it("reads a running experiment past its end date as awaiting a decision", () => {
    expect(derivedExperimentState("running", "2026-12-14", "2026-12-14")).toBe("running");
    expect(derivedExperimentState("running", "2026-12-14", "2026-12-15")).toBe("awaiting_decision");
    expect(derivedExperimentState("running", null, "2027-01-01")).toBe("running");
    expect(derivedExperimentState("draft", "2026-12-14", "2027-01-01")).toBe("draft");
    expect(derivedExperimentState("decided", "2026-12-14", "2027-01-01")).toBe("decided");
    expect(derivedExperimentState("awaiting_decision", "2026-12-14", "2026-12-10")).toBe(
      "awaiting_decision",
    );
  });
});
