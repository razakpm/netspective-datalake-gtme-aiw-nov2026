import { describe, expect, it } from "vitest";
import { campaignKind, campaignTransitionAllowed } from "../../src/index.js";

// Feature 009 task T038.
describe("campaignKind", () => {
  it("is first_time with no earlier sent campaign for the same offer and ICP", () => {
    expect(campaignKind([], "offer-1", "icp1")).toBe("first_time");
    expect(
      campaignKind([{ offerId: "offer-1", icpKey: "icp1", state: "draft" }], "offer-1", "icp1"),
    ).toBe("first_time");
    expect(
      campaignKind([{ offerId: "offer-6", icpKey: "icp1", state: "completed" }], "offer-1", "icp1"),
    ).toBe("first_time");
    expect(
      campaignKind([{ offerId: "offer-1", icpKey: "icp2", state: "completed" }], "offer-1", "icp1"),
    ).toBe("first_time");
    expect(
      campaignKind([{ offerId: "offer-1", icpKey: "icp1", state: "sending" }], "offer-1", "icp1"),
    ).toBe("repeat");
    expect(
      campaignKind([{ offerId: "offer-1", icpKey: "icp1", state: "completed" }], "offer-1", "icp1"),
    ).toBe("repeat");
  });
});
describe("campaign state moves", () => {
  it.each([
    ["draft", "awaiting_approval", true],
    ["draft", "approved", true],
    ["awaiting_approval", "approved", true],
    ["awaiting_approval", "draft", true],
    ["approved", "sending", true],
    ["sending", "completed", true],
    ["draft", "cancelled", true],
    ["approved", "cancelled", true],
    ["sending", "cancelled", false],
    ["completed", "draft", false],
    ["cancelled", "draft", false],
    ["draft", "sending", false],
  ] as const)("%s to %s: %s", (from, to, ok) => {
    expect(campaignTransitionAllowed(from, to)).toBe(ok);
  });
});
