import { describe, expect, it } from "vitest";
import { INTENT_RULES_V1, IntentStateSchema, parseIntentRules } from "../../src/index.js";
import { FIXTURE_NAMES, state } from "./fixtures.js";

// Feature 011 task T010: the rule set intent-rules-1 and the typed state.
describe("intent-rules-1", () => {
  it("parses with its documented hypotheses", () => {
    expect(INTENT_RULES_V1.version).toBe("intent-rules-1");
    expect(INTENT_RULES_V1.reviewDays).toEqual({ high: 3, normal: 14, low: 30 });
    expect(INTENT_RULES_V1.rejectCooldownDays).toBe(30);
    expect(INTENT_RULES_V1.snoozeMaxDays).toBe(30);
    expect(INTENT_RULES_V1.batchSeconds).toBe(10);
    expect(INTENT_RULES_V1.confidence.freshnessDays).toBe(90);
    expect(INTENT_RULES_V1.fallbackOrder.at(-1)).toBe("do_nothing");
  });
  it("refuses a malformed edit", () => {
    expect(() => parseIntentRules({ ...INTENT_RULES_V1, extra: 1 })).toThrow();
    expect(() =>
      parseIntentRules({ ...INTENT_RULES_V1, fallbackOrder: ["research_account"] }),
    ).toThrow();
    expect(() =>
      parseIntentRules({ ...INTENT_RULES_V1, ruleOrder: INTENT_RULES_V1.ruleOrder.slice(1) }),
    ).toThrow();
  });
});

describe("IntentState", () => {
  it.each(FIXTURE_NAMES)("parses the %s fixture", (name) => {
    expect(() => state(name)).not.toThrow();
  });
  it("refuses a name, an address or free text", () => {
    const s = state("northvale-hie");
    expect(IntentStateSchema.safeParse({ ...s, name: "x" }).success).toBe(false);
    expect(
      IntentStateSchema.safeParse({
        ...s,
        contacts: [{ ...s.contacts[0], email: "a@example.org" }],
      }).success,
    ).toBe(false);
  });
});
