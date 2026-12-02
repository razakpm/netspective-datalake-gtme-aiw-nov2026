import { describe, expect, it } from "vitest";
import { blocksScope, validateOutcome } from "../../src/qualification/outcome.js";

// Task T048 (spec FR-025, FR-026).
const ctx = (over: Partial<{ sqlMet: boolean; priorOutcomes: number }> = {}) => ({
  sqlMet: false,
  priorOutcomes: 0,
  today: "2026-12-02",
  ...over,
});
const codes = (r: ReturnType<typeof validateOutcome>) => (r.ok ? [] : r.codes);

describe("validateOutcome", () => {
  it("refuses qualified while the rules say not sales-qualified, and takes no reason", () => {
    expect(codes(validateOutcome({ outcome: "qualified" }, ctx()))).toEqual([
      "not_sales_qualified",
    ]);
    expect(validateOutcome({ outcome: "qualified" }, ctx({ sqlMet: true })).ok).toBe(true);
    expect(
      codes(
        validateOutcome({ outcome: "qualified", reasonKey: "no_response" }, ctx({ sqlMet: true })),
      ),
    ).toContain("reason_not_allowed");
  });
  it("needs one of the ten reasons for not qualified and defer", () => {
    for (const outcome of ["not_qualified", "defer"]) {
      expect(codes(validateOutcome({ outcome }, ctx()))).toEqual(["reason_required"]);
      expect(codes(validateOutcome({ outcome, reasonKey: "made_up" }, ctx()))).toEqual([
        "reason_unknown",
      ]);
      expect(validateOutcome({ outcome, reasonKey: "no_clear_owner" }, ctx()).ok).toBe(true);
    }
  });
  it("needs notes for other", () => {
    expect(codes(validateOutcome({ outcome: "defer", reasonKey: "other" }, ctx()))).toEqual([
      "notes_required",
    ]);
    expect(
      validateOutcome({ outcome: "defer", reasonKey: "other", notes: "Buyer is on leave" }, ctx())
        .ok,
    ).toBe(true);
  });
  it("refuses notes that state a price or a guarantee", () => {
    for (const notes of ["Pricing was too high", "We guarantee a reply"]) {
      expect(
        validateOutcome({ outcome: "defer", reasonKey: "procurement_friction", notes }, ctx()).ok,
      ).toBe(false);
    }
  });
  it("allows a revisit date only with defer, and only in the future", () => {
    const defer = { outcome: "defer", reasonKey: "timing_not_established" };
    expect(validateOutcome({ ...defer, revisitOn: "2027-01-05" }, ctx()).ok).toBe(true);
    expect(codes(validateOutcome({ ...defer, revisitOn: "2026-12-02" }, ctx()))).toEqual([
      "revisit_date_invalid",
    ]);
    expect(
      codes(
        validateOutcome(
          { outcome: "not_qualified", reasonKey: "no_response", revisitOn: "2027-01-05" },
          ctx(),
        ),
      ),
    ).toEqual(["revisit_not_allowed"]);
  });
  it("needs a reason for the change from the second entry on", () => {
    const next = { outcome: "defer", reasonKey: "timing_not_established" };
    expect(codes(validateOutcome(next, ctx({ priorOutcomes: 1 })))).toEqual([
      "change_reason_required",
    ]);
    expect(
      validateOutcome({ ...next, changeReason: "New facts" }, ctx({ priorOutcomes: 1 })).ok,
    ).toBe(true);
  });
  it("refuses an unknown outcome", () => {
    expect(codes(validateOutcome({ outcome: "won" }, ctx()))).toEqual(["outcome_invalid"]);
  });
});

describe("blocksScope", () => {
  it("blocks for not qualified and defer, not for qualified or no outcome yet", () => {
    expect(blocksScope("not_qualified")).toBe(true);
    expect(blocksScope("defer")).toBe(true);
    expect(blocksScope("qualified")).toBe(false);
    expect(blocksScope(null)).toBe(false);
  });
});
