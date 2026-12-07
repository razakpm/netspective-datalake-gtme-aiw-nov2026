import { describe, expect, it } from "vitest";
import {
  BACKWARD_REASONS,
  CLOSING_STAGES,
  HISTORY_MODES,
  OPEN_STAGES,
  OPPORTUNITY_FLAGS,
  STAGES,
  closingReasons,
  isClosingStage,
  stageIndex,
} from "../../src/pipeline/index.js";

// Feature 012 (FR-001, research R-03). The stage order and the reason lists are labelled hypotheses (#61).
describe("stages", () => {
  it("has the 16 stages in order: twelve open, then four closing", () => {
    expect(STAGES).toEqual([
      "target_identified",
      "researched",
      "icp_matched",
      "hypothesis_formed",
      "engaged",
      "offer_requested",
      "session_booked",
      "session_held",
      "problem_validated",
      "qualified",
      "scoping",
      "proposal",
      "won",
      "lost",
      "deferred",
      "disqualified",
    ]);
    expect(OPEN_STAGES).toHaveLength(12);
    expect(CLOSING_STAGES).toEqual(["won", "lost", "deferred", "disqualified"]);
    expect([...OPEN_STAGES, ...CLOSING_STAGES]).toEqual([...STAGES]);
  });
  it("orders open stages and tells closing stages apart", () => {
    expect(stageIndex("researched")).toBe(1);
    expect(stageIndex("proposal")).toBe(11);
    expect(stageIndex("scoping")).toBeLessThan(stageIndex("proposal"));
    expect(isClosingStage("won")).toBe(true);
    expect(isClosingStage("proposal")).toBe(false);
    expect(isClosingStage("not-a-stage")).toBe(false);
  });
  it("lists the closing reasons per stage and the backward-move reasons", () => {
    expect(closingReasons("lost")).toEqual([
      "no_budget",
      "no_economic_buyer",
      "chose_competitor",
      "chose_internal",
      "no_decision",
      "timing",
      "scope_mismatch",
      "other",
    ]);
    expect(closingReasons("deferred")).toEqual([
      "no_economic_buyer",
      "no_funding_path",
      "timing",
      "capacity",
      "waiting_on_buyer",
      "other",
    ]);
    expect(closingReasons("disqualified")).toEqual([
      "icp_excluded",
      "no_problem",
      "not_reachable",
      "duplicate",
      "other",
    ]);
    expect(closingReasons("won")).toEqual(["scope_agreed", "other"]);
    expect(BACKWARD_REASONS).toEqual(["correction", "buyer_regressed", "other"]);
  });
  it("has the two flags and the four history modes", () => {
    expect(OPPORTUNITY_FLAGS).toEqual(["icp_excluded", "trigger_corrected"]);
    expect(HISTORY_MODES).toEqual(["auto", "inferred", "backfilled", "manual"]);
  });
});
