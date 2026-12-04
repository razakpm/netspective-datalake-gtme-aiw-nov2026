import { describe, expect, it } from "vitest";
import { confidenceBand, INTENT_RULES_V1 as R } from "../../src/index.js";
import { state } from "./fixtures.js";

// Feature 011 task T015 (research R-03): the band is fixed rules, never a model.
const band = (name: string, patch?: Parameters<typeof state>[1]) =>
  confidenceBand(state(name, patch), R).band;

describe("confidenceBand", () => {
  it.each([
    ["summitcare-health", "low"],
    ["helixbio", "low"],
    ["northvale-hie", "medium"],
    ["metro-health-partners", "high"],
    ["coastal-hie", "high"],
    ["lakeshore-hie", "low"],
    ["unknown-fit", "low"],
    ["medtech-on-hold", "low"],
    ["low-band-icp1", "low"],
  ])("%s is %s", (name, expected) => {
    expect(band(name)).toBe(expected);
  });
  it("high needs buyer-confirmed pain, a priority fit, no contradiction and fresh evidence", () => {
    expect(band("metro-health-partners", (s) => void (s.icp.fit = "weak"))).toBe("low");
    expect(band("metro-health-partners", (s) => void (s.icp.fit = "possible"))).toBe("high");
    expect(
      band("metro-health-partners", (s) => void (s.contradictions = [{ kind: "signal", id: "x" }])),
    ).toBe("medium");
  });
  it("stale-only evidence is low (90 days, a hypothesis)", () => {
    expect(
      band("northvale-hie", (s) => void (s.problem.newestSupportAt = "2026-09-05T09:00:00.000Z")),
    ).toBe("medium");
    expect(
      band("northvale-hie", (s) => void (s.problem.newestSupportAt = "2026-09-04T08:00:00.000Z")),
    ).toBe("low");
  });
  it("a supported hypothesis needs a current approved signal for medium", () => {
    expect(band("northvale-hie", (s) => void (s.problem.currentApprovedSignals = []))).toBe("low");
  });
  it("engagement alone stays low", () => {
    expect(
      band("summitcare-health", (s) => {
        s.engagement.lastEngagementAt = s.now;
        s.engagement.interestedReplyAt = s.now;
      }),
    ).toBe("low");
  });
  it("says why", () => {
    expect(confidenceBand(state("summitcare-health"), R).reasons).toContain(
      "no_supporting_evidence",
    );
    expect(confidenceBand(state("lakeshore-hie"), R).reasons).toContain("contradiction");
  });
});
