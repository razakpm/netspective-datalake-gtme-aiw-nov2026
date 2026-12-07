import { describe, expect, it } from "vitest";
import { advance } from "../../src/pipeline/index.js";

// Feature 012 (FR-003, FR-006, FR-007, research R-02): forward only, skipped stages inferred, backfilled history.
describe("advance", () => {
  it("moves one stage forward as an auto entry", () => {
    expect(advance("target_identified", ["researched"])).toEqual([
      { fromStage: "target_identified", toStage: "researched", mode: "auto" },
    ]);
  });
  it("changes nothing for a target at or behind the current stage", () => {
    expect(advance("engaged", ["engaged"])).toEqual([]);
    expect(advance("engaged", ["researched"])).toEqual([]);
    expect(advance("scoping", ["icp_matched", "engaged"])).toEqual([]);
    expect(advance("engaged", [])).toEqual([]);
  });
  it("changes nothing for a closed opportunity", () => {
    for (const s of ["won", "lost", "deferred", "disqualified"] as const) {
      expect(advance(s, ["scoping"])).toEqual([]);
    }
  });
  it("fills skipped stages in order as inferred, then the target as auto", () => {
    expect(advance("hypothesis_formed", ["session_held"])).toEqual([
      { fromStage: "hypothesis_formed", toStage: "engaged", mode: "inferred" },
      { fromStage: "engaged", toStage: "offer_requested", mode: "inferred" },
      { fromStage: "offer_requested", toStage: "session_booked", mode: "inferred" },
      { fromStage: "session_booked", toStage: "session_held", mode: "auto" },
    ]);
  });
  it("applies each listed target in order, inferring only real gaps (a download is engaged and requested)", () => {
    expect(advance("hypothesis_formed", ["engaged", "offer_requested"])).toEqual([
      { fromStage: "hypothesis_formed", toStage: "engaged", mode: "auto" },
      { fromStage: "engaged", toStage: "offer_requested", mode: "auto" },
    ]);
    expect(advance("hypothesis_formed", ["offer_requested", "engaged"])).toEqual([
      { fromStage: "hypothesis_formed", toStage: "engaged", mode: "auto" },
      { fromStage: "engaged", toStage: "offer_requested", mode: "auto" },
    ]);
    expect(advance("engaged", ["engaged", "offer_requested"])).toEqual([
      { fromStage: "engaged", toStage: "offer_requested", mode: "auto" },
    ]);
  });
  it("marks the target entry backfilled before go-live, keeping skipped stages inferred", () => {
    expect(advance("researched", ["hypothesis_formed"], { backfilled: true })).toEqual([
      { fromStage: "researched", toStage: "icp_matched", mode: "inferred" },
      { fromStage: "icp_matched", toStage: "hypothesis_formed", mode: "backfilled" },
    ]);
  });
  it("never goes past scoping on its own", () => {
    expect(advance("scoping", ["scoping"])).toEqual([]);
  });
  it("is identical on repeat", () => {
    const a = advance("target_identified", ["problem_validated"]);
    expect(advance("target_identified", ["problem_validated"])).toEqual(a);
    expect(a.map((e) => e.toStage)).toEqual([
      "researched",
      "icp_matched",
      "hypothesis_formed",
      "engaged",
      "offer_requested",
      "session_booked",
      "session_held",
      "problem_validated",
    ]);
  });
});
