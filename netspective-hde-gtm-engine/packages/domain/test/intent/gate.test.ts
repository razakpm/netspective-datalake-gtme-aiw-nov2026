import { describe, expect, it } from "vitest";
import { allowedActions, INTENT_CONFIDENCE_GATE, INTENT_RULES_V1 as R } from "../../src/index.js";
import { FIXTURE_NAMES, state } from "./fixtures.js";
import { mutations, permissive } from "./permissive.js";

// Feature 011 task T033 (US3): the confidence gate across bands.
const states = [
  ...FIXTURE_NAMES.map((n) => state(n)),
  ...[...mutations(11, 200)].map((m) => permissive(m)),
];

describe("the confidence gate", () => {
  it("low never allows anything but research, verify, enrich or do nothing", () => {
    for (const s of states) {
      const r = allowedActions(s, R, "low");
      expect(r.allowed.every((a) => INTENT_CONFIDENCE_GATE.includes(a))).toBe(true);
      for (const x of r.removed) {
        if (!INTENT_CONFIDENCE_GATE.includes(x.action)) expect(x.rules).toContain("low_confidence");
      }
    }
  });
  it("medium allows the outreach and offer actions the other rules permit", () => {
    const r = allowedActions(state("northvale-hie"), R, "medium");
    expect(r.allowed).toEqual(
      expect.arrayContaining(["invite_offer_1", "request_artifact", "offer_offer_5"]),
    );
  });
  it("scoping and paid scope need the qualification state at every band", () => {
    for (const band of ["low", "medium", "high"] as const) {
      const r = allowedActions(state("northvale-hie"), R, band);
      expect(r.allowed).not.toContain("prepare_paid_scope");
      expect(r.allowed).not.toContain("schedule_call");
    }
    expect(allowedActions(state("sql-met"), R, "medium").allowed).toContain("prepare_paid_scope");
    expect(allowedActions(state("sql-not-met"), R, "high").allowed).not.toContain(
      "prepare_paid_scope",
    );
  });
  it("an unknown fit is gated like low confidence", () => {
    const r = allowedActions(state("unknown-fit"), R, "high");
    expect(r.allowed.every((a) => INTENT_CONFIDENCE_GATE.includes(a))).toBe(true);
  });
});
