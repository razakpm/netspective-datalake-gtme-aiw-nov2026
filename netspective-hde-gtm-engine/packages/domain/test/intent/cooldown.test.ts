import { describe, expect, it } from "vitest";
import {
  activeRejection,
  allowedActions,
  isCoolingDown,
  lastRejection,
  INTENT_RULES_V1 as R,
} from "../../src/index.js";
import { state } from "./fixtures.js";

// Feature 011 task T036 (FR-026a): a rejected action waits 30 days or a change of inputs.
describe("the reject cooldown", () => {
  const base = state("recent-rejection");
  const rej = base.rejections[0]!;
  it("blocks the same action with the same inputs within 30 days", () => {
    expect(isCoolingDown(rej, base.now, base.inputsHash, R)).toBe(true);
    expect(isCoolingDown(rej, "2026-12-29T08:59:00.000Z", base.inputsHash, R)).toBe(true);
  });
  it("releases it on day 30, or at once when an input changes", () => {
    expect(isCoolingDown(rej, "2026-12-29T09:00:00.000Z", base.inputsHash, R)).toBe(false);
    expect(isCoolingDown(rej, base.now, "hash-changed", R)).toBe(false);
  });
  it("rejected_recently removes exactly the rejected action, with the reason", () => {
    const r = allowedActions(base, R);
    const hit = r.removed.filter((x) => x.rules.includes("rejected_recently"));
    expect(hit.map((x) => x.action)).toEqual(["invite_offer_1"]);
    expect(hit[0]!.facts).toContain("rejected=wrong_timing");
    const changed = state("recent-rejection", (s) => void (s.inputsHash = "hash-northvale-hie-2"));
    expect(allowedActions(changed, R).allowed).toContain("invite_offer_1");
  });
  it("finds the active and the latest rejection", () => {
    expect(activeRejection("invite_offer_1", base, R)?.reasonCode).toBe("wrong_timing");
    expect(activeRejection("offer_offer_5", base, R)).toBeNull();
    const changed = state("recent-rejection", (s) => void (s.inputsHash = "other"));
    expect(activeRejection("invite_offer_1", changed, R)).toBeNull();
    expect(lastRejection("invite_offer_1", changed)?.reasonCode).toBe("wrong_timing");
  });
});
