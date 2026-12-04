import { describe, expect, it } from "vitest";
import { buyingStage, INTENT_RULES_V1 as R } from "../../src/index.js";
import { state } from "./fixtures.js";

// Feature 011 task T016 (research R-04): first match wins.
describe("buyingStage", () => {
  it.each([
    ["helixbio", "not_a_target"],
    ["medtech-on-hold", "not_a_target"],
    ["coastal-hie", "scoping"],
    ["metro-health-partners", "qualifying"],
    ["northvale-hie", "problem_suspected"],
    ["summitcare-health", "no_signal"],
  ])("%s is %s", (name, expected) => {
    expect(buyingStage(state(name), R)).toBe(expected);
  });
  it("follows the order not_a_target, deferred, scoping, qualifying, engaged, confirmed, suspected", () => {
    const s = state("coastal-hie");
    s.qualification.latestOutcome = "defer";
    expect(buyingStage(s, R)).toBe("deferred");
    s.icp.fit = "excluded";
    expect(buyingStage(s, R)).toBe("not_a_target");
    const e = state("summitcare-health", (x) => void (x.workshops.booked = 1));
    expect(buyingStage(e, R)).toBe("engaged");
    const c = state("summitcare-health", (x) => {
      x.problem.buyerConfirmed = [{ kind: "signal", id: "b1" }];
    });
    expect(buyingStage(c, R)).toBe("problem_confirmed");
  });
  it("never reaches problem_confirmed from engagement alone", () => {
    const s = state("summitcare-health", (x) => void (x.engagement.lastEngagementAt = x.now));
    expect(buyingStage(s, R)).toBe("no_signal");
  });
});
