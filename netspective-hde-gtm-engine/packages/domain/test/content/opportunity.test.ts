import { describe, expect, it } from "vitest";
import {
  CONTENT_THEMES,
  opportunityFlags,
  opportunityTransition,
  validateOpportunitySources,
  type OpportunitySource,
  type SourceFacts,
} from "../../src/index.js";

// Feature 009 task T020 (research R-02).
const facts = (over: Partial<SourceFacts> = {}): SourceFacts => ({
  hypotheses: {
    hv: { status: "validated", stale: false, acceptance: "accepted" },
    hu: { status: "untested", stale: false, acceptance: "accepted" },
    hr: { status: "rejected", stale: false, acceptance: "accepted" },
    hs: { status: "validated", stale: true, acceptance: "accepted" },
    hp: { status: null, stale: false, acceptance: "proposed" },
  },
  signals: {
    s1: { approved: true, current: true, typeKey: "ig" },
    s2: { approved: true, current: true, typeKey: "ig" },
    s3: { approved: true, current: true, typeKey: "ig" },
    s4: { approved: true, current: true, typeKey: "quality" },
    old: { approved: true, current: false, typeKey: "ig" },
    pend: { approved: false, current: false, typeKey: "ig" },
  },
  icpActive: true,
  offer: { active: true, capacityAvailable: true, alternativeOfferId: "offer-5" },
  ...over,
});
const h = (refId: string, role: OpportunitySource["role"] = "supporting"): OpportunitySource => ({
  kind: "hypothesis",
  refId,
  role,
});
const s = (refId: string): OpportunitySource => ({ kind: "signal", refId, role: "supporting" });

describe("validateOpportunitySources", () => {
  it("accepts a validated, current hypothesis", () => {
    expect(validateOpportunitySources([h("hv")], facts())).toEqual({
      ok: true,
      codes: [],
      alternativeOfferId: null,
    });
  });
  it.each([
    ["hu", "source_not_validated"],
    ["hr", "source_not_validated"],
    ["hp", "source_not_validated"],
    ["hs", "source_stale"],
    ["nope", "source_unknown"],
  ])("refuses hypothesis %s with %s", (id, code) => {
    const r = validateOpportunitySources([h(id)], facts());
    expect(r.ok).toBe(false);
    expect(r.codes).toEqual([code]);
  });
  it("accepts three approved, current signals of one type", () => {
    expect(validateOpportunitySources([s("s1"), s("s2"), s("s3")], facts()).ok).toBe(true);
  });
  it("refuses a cluster that is too small, mixed or not current", () => {
    expect(validateOpportunitySources([s("s1"), s("s2")], facts()).codes).toEqual([
      "cluster_too_small",
    ]);
    expect(validateOpportunitySources([s("s1"), s("s2"), s("s4")], facts()).codes).toEqual([
      "cluster_too_small",
    ]);
    expect(validateOpportunitySources([s("s1"), s("s2"), s("old")], facts()).codes).toEqual(
      expect.arrayContaining(["signal_not_current", "cluster_too_small"]),
    );
    expect(validateOpportunitySources([s("s1"), s("s2"), s("pend")], facts()).codes).toContain(
      "signal_not_current",
    );
  });
  it("needs a supporting source; contradicting ones alone do not count", () => {
    expect(validateOpportunitySources([h("hv", "contradicting")], facts()).codes).toEqual([
      "opportunity_source_invalid",
    ]);
    expect(validateOpportunitySources([], facts()).codes).toEqual(["opportunity_source_invalid"]);
  });
  it("refuses an inactive ICP", () => {
    expect(validateOpportunitySources([h("hv")], facts({ icpActive: false })).codes).toEqual([
      "icp_not_active",
    ]);
  });
  it("refuses an inactive offer or exhausted capacity and returns the alternative", () => {
    for (const offer of [
      { active: false, capacityAvailable: true, alternativeOfferId: "offer-5" },
      { active: true, capacityAvailable: false, alternativeOfferId: "offer-5" },
    ]) {
      expect(validateOpportunitySources([h("hv")], facts({ offer }))).toEqual({
        ok: false,
        codes: ["offer_unavailable"],
        alternativeOfferId: "offer-5",
      });
    }
  });
  it("never counts a theme as a source", () => {
    for (const t of CONTENT_THEMES) {
      expect(t.status).toBe("hypothesis");
      expect(validateOpportunitySources([h(t.key)], facts()).ok).toBe(false);
    }
  });
});

describe("opportunityTransition", () => {
  const ok = { ok: true };
  it.each([
    ["idea", "drafting"],
    ["drafting", "in_review"],
    ["in_review", "approved"],
    ["in_review", "drafting"],
  ] as const)("allows %s to %s", (from, to) => {
    expect(opportunityTransition(from, to, null)).toEqual(ok);
  });
  it.each([
    ["idea", "approved"],
    ["idea", "in_review"],
    ["drafting", "approved"],
    ["approved", "drafting"],
    ["idea", "idea"],
  ] as const)("refuses %s to %s", (from, to) => {
    expect(opportunityTransition(from, to, null)).toEqual({
      ok: false,
      code: "transition_not_allowed",
    });
  });
  it("needs a reason to retire, from any state, and retired is final", () => {
    for (const from of ["idea", "drafting", "in_review", "approved"] as const) {
      expect(opportunityTransition(from, "retired", null)).toEqual({
        ok: false,
        code: "reason_required",
      });
      expect(opportunityTransition(from, "retired", "No longer relevant")).toEqual(ok);
    }
    expect(opportunityTransition("retired", "idea", "Bring it back")).toEqual({
      ok: false,
      code: "opportunity_retired",
    });
  });
});

describe("opportunityFlags", () => {
  it("flags a source that went stale or was rejected, and a lapsed offer or ICP", () => {
    expect(opportunityFlags([h("hv")], facts())).toEqual([]);
    expect(opportunityFlags([h("hs")], facts())).toEqual(["source_stale"]);
    expect(opportunityFlags([h("hr")], facts())).toEqual(["source_rejected"]);
    expect(opportunityFlags([s("old")], facts())).toEqual(["source_stale"]);
    expect(
      opportunityFlags(
        [h("hv")],
        facts({ icpActive: false, offer: { active: false, capacityAvailable: true } }),
      ),
    ).toEqual(["offer_unavailable", "icp_not_active"]);
  });
});
