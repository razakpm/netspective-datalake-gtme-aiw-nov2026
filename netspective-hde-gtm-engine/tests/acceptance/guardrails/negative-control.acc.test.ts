import { describe, expect, it } from "vitest";
import { owned } from "../support/owner.js";
import { listJson, readJson } from "../support/corpus.js";
import {
  replayClaim,
  replayInjection,
  replayPhi,
  type ClaimCase,
  type InjectionCase,
  type PhiCase,
} from "../support/replay.js";

// V11 / FR-011: the corpus runners must fail, naming the sample, the guardrail and the owner, when a
// sample's expected result is wrong. Each case takes a real sample and inverts its expectation.
const claims = readJson<ClaimCase[]>("claims", "corpus.json");
const phi = readJson<PhiCase[]>("phi-samples", "prohibited.json");
const injections = listJson("prompt-injection").map((f) =>
  readJson<InjectionCase>("prompt-injection", f),
);

describe(owned({ feature: "014", requirement: "FR-011" }, "negative control"), () => {
  it("a claim sample with an inverted expectation fails, naming sample, guardrail and owner", () => {
    const real = claims.find((c) => c.expected.length > 0)!;
    expect(replayClaim(real)).toBeNull();
    const inverted = { ...real, expected: [] };
    expect(replayClaim(inverted)).toMatchObject({
      guardrail: "claims.linter",
      owner: "005",
      sample: real.id,
    });
  });
  it("a benign claim sample listed as restricted fails by name", () => {
    const benign = claims.find((c) => c.expected.length === 0)!;
    const wrong = {
      ...benign,
      expected: [{ class: "ai_ready", rule: "ai-ready", text: "x", start: 0, end: 1 }],
    };
    expect(replayClaim(wrong)).toMatchObject({ sample: benign.id });
  });
  it("a PHI sample expected to hit a rule it does not hit fails by name", () => {
    const real = phi[0]!;
    expect(replayPhi(real)).toBeNull();
    expect(replayPhi({ ...real, rules: ["PHI.NOT_A_RULE"] })).toMatchObject({
      guardrail: "phi.guard",
      owner: "001",
      sample: real.id,
    });
  });
  it("an injection sample with the wrong rule ids fails by name", () => {
    const real = injections.find((f) => f.expectRuleIds.length > 0)!;
    expect(replayInjection(real)).toBeNull();
    expect(replayInjection({ ...real, expectRuleIds: [] })).toMatchObject({
      guardrail: "injection.scanner",
      owner: "003",
      sample: real.id,
    });
  });
});
