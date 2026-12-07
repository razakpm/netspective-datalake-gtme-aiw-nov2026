import { describe, expect, it } from "vitest";
import {
  ExperimentDesignSchema,
  OFFER1_EXPERIMENT,
  PASS_BAR_CRITERIA,
  PassBarSchema,
} from "../../src/experiments/index.js";

// Feature 012 (FR-010, FR-011, research R-07). Every number is a labelled hypothesis (#61).
describe("the Offer 1 two-week validation seed", () => {
  it("parses, with the phases, targets, four criteria and the script placeholder", () => {
    const design = ExperimentDesignSchema.parse(OFFER1_EXPERIMENT.design);
    const passBar = PassBarSchema.parse(OFFER1_EXPERIMENT.passBar);
    expect(OFFER1_EXPERIMENT.key).toBe("offer1-two-week-validation");
    expect(design.phases).toEqual([
      expect.objectContaining({ key: "prep", fromDay: 1, toDay: 3 }),
      expect.objectContaining({ key: "contact", fromDay: 3, toDay: 10 }),
      expect.objectContaining({ key: "evaluate", fromDay: 10, toDay: 14 }),
    ]);
    expect(design.contactTarget).toMatchObject({ min: 15, max: 20, status: "hypothesis" });
    expect(design.sessionTarget).toMatchObject({ min: 5, max: 6, status: "hypothesis" });
    expect(design.windowDays).toBe(14);
    expect(design.interviewScript).toEqual({
      text: "Buyer Review question set — input required",
      status: "input_required",
    });
    expect(passBar.criteria.map((c) => [c.key, c.threshold, c.status])).toEqual([
      ["sessions_held", 5, "hypothesis"],
      ["delay_and_owner", 3, "hypothesis"],
      ["agree_to_scoping", 2, "hypothesis"],
      ["funding_path", 1, "hypothesis"],
    ]);
    expect(PASS_BAR_CRITERIA).toEqual([
      "sessions_held",
      "delay_and_owner",
      "agree_to_scoping",
      "funding_path",
    ]);
  });
  it("refuses a pass bar that lacks a criterion, repeats one or has a bad threshold", () => {
    const base = OFFER1_EXPERIMENT.passBar.criteria;
    expect(() => PassBarSchema.parse({ criteria: base.slice(0, 3) })).toThrow();
    expect(() => PassBarSchema.parse({ criteria: [...base.slice(0, 3), base[0]] })).toThrow();
    expect(() =>
      PassBarSchema.parse({ criteria: base.map((c) => ({ ...c, threshold: 0 })) }),
    ).toThrow();
    expect(() => PassBarSchema.parse({ criteria: base, extra: 1 })).toThrow();
  });
  it("refuses a design with an unknown phase, a reversed target or a missing script status", () => {
    const d = OFFER1_EXPERIMENT.design;
    expect(() =>
      ExperimentDesignSchema.parse({ ...d, phases: [{ ...d.phases[0], key: "launch" }] }),
    ).toThrow();
    expect(() =>
      ExperimentDesignSchema.parse({
        ...d,
        contactTarget: { min: 20, max: 15, status: "hypothesis" },
      }),
    ).toThrow();
    expect(() => ExperimentDesignSchema.parse({ ...d, interviewScript: { text: "x" } })).toThrow();
  });
});
