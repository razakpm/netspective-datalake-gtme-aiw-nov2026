import { describe, expect, it } from "vitest";
import {
  APPROVAL_RULE_VERSION,
  approvalReasons,
  coverState,
  type ApprovalContext,
} from "../../src/index.js";

// Feature 009 task T048 (research R-10).
const none: ApprovalContext = {
  campaignKind: "repeat",
  personalised: false,
  strongFit: false,
  accountNamed: false,
  caseStudyClaim: false,
  uncertainHypothesis: false,
};
describe("approvalReasons", () => {
  it("is empty when nothing applies", () => {
    expect(approvalReasons(none)).toEqual([]);
    expect(approvalReasons({ ...none, personalised: true })).toEqual([]);
    expect(approvalReasons({ ...none, strongFit: true })).toEqual([]);
    expect(APPROVAL_RULE_VERSION).toBe("approval-rules-1");
  });
  it.each([
    [{ campaignKind: "first_time" as const }, ["first_time_campaign"]],
    [{ personalised: true, strongFit: true }, ["high_value_personalised"]],
    [{ accountNamed: true }, ["high_value_personalised"]],
    [{ caseStudyClaim: true }, ["case_study_evidence"]],
    [{ uncertainHypothesis: true }, ["uncertain_hypothesis"]],
  ])("gives %j", (over, reasons) => {
    expect(approvalReasons({ ...none, ...over })).toEqual(reasons);
  });
  it("combines reasons in a fixed order", () => {
    expect(
      approvalReasons({
        campaignKind: "first_time",
        personalised: true,
        strongFit: true,
        accountNamed: true,
        caseStudyClaim: true,
        uncertainHypothesis: true,
      }),
    ).toEqual([
      "first_time_campaign",
      "high_value_personalised",
      "case_study_evidence",
      "uncertain_hypothesis",
    ]);
  });
});
describe("coverState", () => {
  it("covers only the exact version with the content still approved", () => {
    const m = {
      needsApproval: true,
      messageHash: "h1",
      approvedHashes: ["h1"],
      contentStillApproved: true,
    };
    expect(coverState(m)).toBe("covered");
    expect(coverState({ ...m, needsApproval: false, approvedHashes: [] })).toBe("not_needed");
    expect(coverState({ ...m, approvedHashes: [] })).toBe("missing");
    expect(coverState({ ...m, approvedHashes: ["h0"] })).toBe("stale");
    expect(coverState({ ...m, contentStillApproved: false })).toBe("stale");
  });
});
