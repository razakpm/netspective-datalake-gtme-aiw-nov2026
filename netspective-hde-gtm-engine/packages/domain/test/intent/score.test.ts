import { describe, expect, it } from "vitest";
import { INTENT_RULES_V1 as R, secondaryScore } from "../../src/index.js";

// Feature 011 task T017: the secondary, filter-only score (a hypothesis).
describe("secondaryScore", () => {
  it("stays within 0 to 100 and is identical on repeat", () => {
    const top = { band: "high", stage: "scoping", urgency: "high", fit: "strong" } as const;
    expect(secondaryScore(top, R)).toBe(100);
    expect(secondaryScore(top, R)).toBe(secondaryScore(top, R));
    expect(
      secondaryScore({ band: "low", stage: "no_signal", urgency: "low", fit: "unknown" }, R),
    ).toBe(10);
  });
  it("is zero for an account that is not a target", () => {
    expect(
      secondaryScore({ band: "high", stage: "not_a_target", urgency: "high", fit: "strong" }, R),
    ).toBe(0);
  });
  it("orders a medium, suspected ICP 1 account above a low one", () => {
    const a = secondaryScore(
      { band: "medium", stage: "problem_suspected", urgency: "normal", fit: "strong" },
      R,
    );
    const b = secondaryScore(
      { band: "low", stage: "no_signal", urgency: "low", fit: "possible" },
      R,
    );
    expect(a).toBeGreaterThan(b);
  });
});
