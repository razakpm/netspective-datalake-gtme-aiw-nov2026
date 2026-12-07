import { describe, expect, it } from "vitest";
import {
  SEEDED_TARGETS,
  TO_BE_PROVIDED,
  currentTarget,
  type TargetVersion,
} from "../../src/analytics/index.js";

// Feature 012 (FR-027, research R-10): targets are append-only versions; the latest is current; a KPI without one reads
// "to be provided".
const v = (over: Partial<TargetVersion>): TargetVersion => ({
  kpiKey: "offer1.booked_to_held",
  versionNo: 1,
  value: 70,
  status: "hypothesis",
  source: "guardrails",
  note: null,
  reviewedAt: "2026-12-04T00:00:00.000Z",
  ...over,
});
describe("targets", () => {
  it("seeds the three guardrail targets as hypotheses", () => {
    expect(SEEDED_TARGETS).toEqual([
      { key: "offer1.booked_to_held", value: 70 },
      { key: "offer1.held_to_scoping", value: 30 },
      { key: "offer1.request_to_held", value: 60 },
    ]);
  });
  it("takes the highest version of a key as current", () => {
    const versions = [
      v({ versionNo: 1 }),
      v({ versionNo: 3, value: 80, status: "measured" }),
      v({ versionNo: 2, value: 75 }),
    ];
    expect(currentTarget("offer1.booked_to_held", versions)).toMatchObject({
      versionNo: 3,
      value: 80,
      status: "measured",
    });
  });
  it("is null (to be provided) for a key with no target", () => {
    expect(currentTarget("operations.capacity_used", [v({})])).toBeNull();
    expect(TO_BE_PROVIDED).toBe("to be provided");
  });
  it("is identical on repeat", () => {
    const versions = [v({ versionNo: 2 }), v({ versionNo: 1 })];
    expect(currentTarget("offer1.booked_to_held", versions)).toEqual(
      currentTarget("offer1.booked_to_held", versions),
    );
  });
});
