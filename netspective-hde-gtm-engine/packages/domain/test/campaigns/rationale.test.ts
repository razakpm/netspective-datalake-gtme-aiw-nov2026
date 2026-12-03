import { describe, expect, it } from "vitest";
import { buildRationale, RATIONALE_RULE_VERSION, type RationaleFacts } from "../../src/index.js";

// Feature 009 task T037 (research R-09).
const facts = (over: Partial<RationaleFacts> = {}): RationaleFacts => ({
  contact: { id: "ct1", buyerRole: "integration_lead", roleLabel: "Integration lead" },
  account: { id: "a1", name: "Northvale HIE" },
  offer: { id: "offer-1", name: "Sender Onboarding Friction Map", capacityState: "room" },
  recommendation: {
    id: "rec1",
    outcome: "offer",
    offerId: "offer-1",
    createdAt: "2026-12-01T10:00:00Z",
  },
  hypothesis: {
    id: "h1",
    category: "onboarding_friction",
    status: "validated",
    stale: false,
    supportingIds: ["s1"],
    contradictingIds: ["s9"],
  },
  signal: { id: "s2", typeKey: "implementation_guide_change", observedAt: "2026-11-30T00:00:00Z" },
  ...over,
});

describe("buildRationale", () => {
  it("builds the four parts with evidence and contradicting refs", () => {
    const r = buildRationale(facts());
    if (!r.ok) throw new Error(r.code);
    expect(r.ruleVersion).toBe(RATIONALE_RULE_VERSION);
    expect(r.usesUncertainHypothesis).toBe(false);
    expect(r.rationale.person).toEqual({
      text: "Their recorded buyer role at Northvale HIE is Integration lead.",
      evidenceRefs: ["ct1"],
      contradictingRefs: [],
    });
    expect(r.rationale.offer.evidenceRefs).toEqual(["rec1"]);
    expect(r.rationale.offer.text).toContain("Sender Onboarding Friction Map");
    expect(r.rationale.now.evidenceRefs).toEqual(["h1", "s1", "s2"]);
    expect(r.rationale.now.contradictingRefs).toEqual(["s9"]);
    expect(r.rationale.now.text).toContain("2026-11-30");
  });
  it("always says what would change it", () => {
    const r = buildRationale(facts());
    if (!r.ok) throw new Error(r.code);
    const t = r.rationale.wouldChange.text;
    for (const c of [
      "unsubscribes or refuses",
      "rejected or goes stale",
      "s9",
      "capacity",
      "another offer",
    ])
      expect(t).toContain(c);
    const noContra = buildRationale(
      facts({ hypothesis: { ...facts().hypothesis!, contradictingIds: [] } }),
    );
    if (!noContra.ok) throw new Error(noContra.code);
    expect(noContra.rationale.wouldChange.text).not.toContain("contradicting");
  });
  it("refuses with a code when a part is missing", () => {
    expect(buildRationale(facts({ contact: { id: "ct1", buyerRole: null } }))).toEqual({
      ok: false,
      code: "no_person_reason",
    });
    expect(buildRationale(facts({ contact: { id: "ct1", buyerRole: "unknown" } }))).toEqual({
      ok: false,
      code: "no_person_reason",
    });
    expect(buildRationale(facts({ recommendation: null }))).toEqual({
      ok: false,
      code: "offer_not_recommended",
    });
    expect(
      buildRationale(facts({ recommendation: { ...facts().recommendation!, offerId: "offer-6" } })),
    ).toEqual({ ok: false, code: "offer_not_recommended" });
    expect(buildRationale(facts({ hypothesis: null, signal: null }))).toEqual({
      ok: false,
      code: "no_reason_now",
    });
    expect(
      buildRationale(facts({ hypothesis: { ...facts().hypothesis!, stale: true }, signal: null })),
    ).toEqual({ ok: false, code: "no_reason_now" });
  });
  it("allows an uncertain hypothesis and flags it", () => {
    const r = buildRationale(
      facts({ hypothesis: { ...facts().hypothesis!, status: "strengthening" } }),
    );
    expect(r.ok && r.usesUncertainHypothesis).toBe(true);
    expect(r.ok && r.rationale.now.text).toContain("uncertain");
  });
  it("is the same for the same facts", () => {
    expect(buildRationale(facts())).toEqual(buildRationale(facts()));
  });
});
