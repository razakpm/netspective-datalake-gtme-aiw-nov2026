import { describe, expect, it } from "vitest";
import {
  allowedActions,
  buyingStage,
  confidenceBand,
  fallbackAlternatives,
  fallbackChoice,
  INTENT_RULES_V1 as R,
  supportingRefs,
  targetFor,
  templateRationale,
  templateWhy,
  type NbaAction,
} from "../../src/index.js";
import { state } from "./fixtures.js";
import { permissive } from "./permissive.js";

// Feature 011 task T025 (research R-06): the fixed fallback and its template explanation.
const choose = (name: string) => {
  const s = state(name);
  return fallbackChoice(allowedActions(s, R).allowed, s, R);
};

describe("fallbackChoice", () => {
  it.each([
    ["summitcare-health", "research_account"],
    ["helixbio", "do_nothing"],
    ["northvale-hie", "invite_offer_1"],
    ["riverbend-health", "invite_offer_6"],
    ["scenario-g-offer6-full", "offer_offer_5"],
    ["metro-health-partners", "request_qualification_info"],
    ["coastal-hie", "alert_service_lead"],
    ["unknown-fit", "verify_icp"],
    ["lakeshore-hie", "research_account"],
  ] as const)("%s → %s", (name, expected) => {
    expect(choose(name)).toBe(expected);
  });
  it("takes the first allowed action in the fixed order", () => {
    const order = R.fallbackOrder;
    for (let i = 0; i < order.length; i++) {
      const allowed: NbaAction[] = [...order.slice(i)];
      expect(fallbackChoice(allowed, permissive(), R)).toBe(order[i]);
    }
    expect(fallbackChoice([], permissive(), R)).toBe("do_nothing");
  });
  it("offers up to two alternatives from the allowed set", () => {
    const s = state("northvale-hie");
    const allowed = allowedActions(s, R).allowed;
    const alts = fallbackAlternatives("invite_offer_1", allowed, R);
    expect(alts).toEqual(["offer_offer_5", "request_artifact"]);
    expect(fallbackAlternatives("do_nothing", ["do_nothing"], R)).toEqual([]);
  });
});

describe("templates", () => {
  it("answer why this, why now, why this person and what would change it, within limits", () => {
    for (const name of ["summitcare-health", "helixbio", "scenario-g-offer6-full", "coastal-hie"]) {
      const s = state(name);
      const { band, reasons } = confidenceBand(s, R);
      const result = allowedActions(s, R, band);
      const action = fallbackChoice(result.allowed, s, R);
      const why = templateWhy({
        action,
        target: targetFor(action, s),
        band,
        stage: buyingStage(s, R),
        result,
        state: s,
      });
      for (const k of ["this", "now", "person", "wouldChange"] as const) {
        expect(why[k].length).toBeGreaterThan(10);
        expect(why[k].length).toBeLessThanOrEqual(300);
        expect(why[k]).not.toMatch(/AI-ready|SLA|guarantee|\$/i);
      }
      const rationale = templateRationale({
        band,
        bandReasons: reasons,
        stage: buyingStage(s, R),
        state: s,
      });
      expect(rationale.length).toBeLessThanOrEqual(600);
    }
    const g = state("scenario-g-offer6-full");
    const result = allowedActions(g, R);
    const why = templateWhy({
      action: "offer_offer_5",
      target: targetFor("offer_offer_5", g),
      band: result.band,
      stage: "problem_suspected",
      result,
      state: g,
    });
    expect(why.wouldChange).toMatch(/full offer/);
  });
  it("always has at least one evidence reference, at most ten", () => {
    expect(supportingRefs("research_account", state("unknown-fit"))).toEqual([
      { kind: "account", id: "unknown-fit-account" },
    ]);
    const refs = supportingRefs("invite_offer_1", state("northvale-hie"));
    expect(refs[0]).toEqual({ kind: "offer", id: "off-1" });
    expect(refs.length).toBeGreaterThan(1);
    expect(refs.length).toBeLessThanOrEqual(10);
  });
  it("targets the contact for contact actions and the missing role for enrich", () => {
    const s = state("northvale-hie");
    expect(targetFor("invite_offer_1", s)).toEqual({ kind: "contact", id: "c-nv-1" });
    expect(targetFor("enrich_stakeholder", s)).toEqual({
      kind: "stakeholder_role",
      id: "economic_buyer",
    });
    expect(targetFor("research_account", s)).toEqual({ kind: "account", id: "northvale-hie" });
    expect(targetFor("suppress_contact", state("pending-opt-out"))).toEqual({
      kind: "contact",
      id: "c-nv-2",
    });
  });
});
