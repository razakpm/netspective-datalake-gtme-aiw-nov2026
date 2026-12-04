import { describe, expect, it } from "vitest";
import { knownTargets, verifyChoice, type ChoiceToVerify, type Ref } from "../../src/index.js";
import { state } from "./fixtures.js";

// Feature 011 task T026: the assistant's choice is checked against the allowed set and supplied evidence.
const s = state("northvale-hie");
const allowed = ["do_nothing", "research_account", "invite_offer_1", "offer_offer_5"] as const;
const refs: Ref[] = [
  { kind: "hypothesis", id: "h-nv-1" },
  { kind: "signal", id: "s-nv-1" },
];
const ok: ChoiceToVerify = {
  action: "invite_offer_1",
  target: { kind: "contact", id: "c-nv-1" },
  alternatives: [{ action: "offer_offer_5" }],
  evidenceRefs: [{ kind: "hypothesis", id: "h-nv-1" }],
};
const v = (o: Partial<ChoiceToVerify>) =>
  verifyChoice({ ...ok, ...o }, allowed, refs, knownTargets(s));

describe("verifyChoice", () => {
  it("accepts a choice within the set citing supplied evidence", () => {
    expect(v({})).toEqual({ ok: true });
  });
  it.each([
    [{ action: "invite_offer_6" }, "action_not_allowed"],
    [{ alternatives: [{ action: "prepare_paid_scope" }] }, "alternative_not_allowed"],
    [{ alternatives: [{ action: "invite_offer_1" }] }, "alternative_not_allowed"],
    [{ target: { kind: "contact", id: "c-elsewhere" } }, "unknown_target"],
    [{ target: { kind: "stakeholder_role", id: "economic_buyer" } }, "unknown_target"],
    [{ evidenceRefs: [{ kind: "signal", id: "s-made-up" }] }, "unknown_evidence"],
    [{ evidenceRefs: [] }, "unknown_evidence"],
  ] as [Partial<ChoiceToVerify>, string][])("refuses %j with %s", (patch, code) => {
    expect(v(patch)).toEqual({ ok: false, code });
  });
});
