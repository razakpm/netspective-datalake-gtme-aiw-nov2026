import { describe, expect, it } from "vitest";
import { INTENT_RULES_V1 as R, reviewAt, urgencyOf } from "../../src/index.js";
import { NOW, state } from "./fixtures.js";

// Feature 011 task T025 (research R-07): urgency and the review date (hypotheses).
describe("urgencyOf", () => {
  it("is high when the SQL rule is met", () => {
    expect(urgencyOf("alert_service_lead", state("coastal-hie"), R)).toBe("high");
  });
  it("is high for buyer-confirmed pain newer than 14 days, normal when older", () => {
    const s = state(
      "metro-health-partners",
      (x) => void (x.problem.buyerConfirmedNewestAt = "2026-11-25T09:00:00.000Z"),
    );
    expect(urgencyOf("request_qualification_info", s, R)).toBe("high");
    expect(urgencyOf("request_qualification_info", state("metro-health-partners"), R)).toBe(
      "normal",
    );
  });
  it("is high for an interested reply newer than 7 days", () => {
    const s = state(
      "northvale-hie",
      (x) => void (x.engagement.interestedReplyAt = "2026-12-01T09:00:00.000Z"),
    );
    expect(urgencyOf("invite_offer_1", s, R)).toBe("high");
    const old = state(
      "northvale-hie",
      (x) => void (x.engagement.interestedReplyAt = "2026-11-20T09:00:00.000Z"),
    );
    expect(urgencyOf("invite_offer_1", old, R)).toBe("normal");
  });
  it("is low for do nothing, and for research with no recent engagement", () => {
    expect(urgencyOf("do_nothing", state("coastal-hie"), R)).toBe("low");
    expect(urgencyOf("research_account", state("northvale-hie"), R)).toBe("low");
    expect(urgencyOf("research_account", state("summitcare-health"), R)).toBe("normal");
  });
});

describe("reviewAt", () => {
  it("adds 3, 14 or 30 days", () => {
    expect(reviewAt("high", NOW, R)).toBe("2026-12-07T09:00:00.000Z");
    expect(reviewAt("normal", NOW, R)).toBe("2026-12-18T09:00:00.000Z");
    expect(reviewAt("low", NOW, R)).toBe("2027-01-03T09:00:00.000Z");
  });
});
