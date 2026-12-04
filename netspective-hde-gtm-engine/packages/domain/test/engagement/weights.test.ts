import { describe, expect, it } from "vitest";
import {
  ENGAGEMENT_CATEGORIES,
  ENGAGEMENT_KINDS,
  ENGAGEMENT_WEIGHTS_VERSION,
  isEngagementKind,
  weightOf,
} from "../../src/index.js";

// Feature 010 task T041 (research R-14, spec SC-008).
describe("engagement weights", () => {
  it("gives every kind a category, a strength 0 to 100 and a reliability flag", () => {
    expect(ENGAGEMENT_WEIGHTS_VERSION).toBe("engagement-weights-1");
    for (const k of ENGAGEMENT_KINDS) {
      const w = weightOf(k);
      expect(ENGAGEMENT_CATEGORIES).toContain(w.category);
      expect(Number.isInteger(w.strength) && w.strength >= 0 && w.strength <= 100, k).toBe(true);
      expect(typeof w.reliable).toBe("boolean");
    }
  });
  it("keeps opens near zero and unreliable, below every strong kind", () => {
    const open = weightOf("opened");
    expect(open.reliable).toBe(false);
    expect(open.strength).toBeLessThanOrEqual(5);
    for (const strong of [
      "replied",
      "form_submitted",
      "attended",
      "pain_confirmed",
      "owner_identified",
      "funding_confirmed",
    ] as const) {
      expect(weightOf(strong).strength, strong).toBeGreaterThan(weightOf("opened").strength);
      expect(weightOf(strong).strength, strong).toBeGreaterThan(weightOf("clicked").strength);
      expect(weightOf(strong).strength).toBeGreaterThanOrEqual(70);
    }
  });
  it("puts confirmed facts in human_confirmed_discovery and auto-replies at zero", () => {
    expect(weightOf("funding_confirmed").category).toBe("human_confirmed_discovery");
    expect(weightOf("auto_replied").strength).toBe(0);
    expect(weightOf("missed").category).toBe("internal_delivery_capacity");
    expect(isEngagementKind("replied")).toBe(true);
    expect(isEngagementKind("liked")).toBe(false);
  });
});
