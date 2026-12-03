import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PERSONALISATION_RULES_VERSION,
  PERSONALISATION_SUGGESTIONS,
  personalisationCodes,
  personalisationFindings,
} from "../../src/index.js";

// Feature 009 task T034 (research R-05): the personalisation corpus.
const corpus = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../tests/fixtures/content/personalisation-lines.json"),
    "utf8",
  ),
) as { failing: { text: string; code: string }[]; passing: string[] };
const ctx = { accountNames: ["Northvale HIE", "Riverbend Health"] };

describe("personalisation corpus", () => {
  it("holds at least 30 failing and 15 passing lines", () => {
    expect(corpus.failing.length).toBeGreaterThanOrEqual(30);
    expect(corpus.passing.length).toBeGreaterThanOrEqual(15);
  });
  it.each(corpus.failing.map((f) => [f.text, f.code]))("refuses %j with %s", (text, code) => {
    expect(personalisationCodes(text, "framing", ctx)).toContain(code);
  });
  it.each(corpus.passing.map((t) => [t]))("accepts %j", (text) => {
    expect(personalisationCodes(text, "framing", ctx)).toEqual([]);
  });
});

describe("personalisation rules", () => {
  const role = [{ kind: "role" as const, ref: "integration_lead" }];
  it("allows a hypothesis as a question, not as a statement", () => {
    expect(
      personalisationCodes("Your onboarding is stalled at rejection review.", "framing", ctx),
    ).toEqual(["hypothesis_as_statement"]);
    expect(
      personalisationCodes("Is your onboarding stalled at rejection review?", "question", ctx),
    ).toEqual([]);
    expect(
      personalisationCodes("Your onboarding is stalled at rejection review", "question", ctx),
    ).toEqual([]);
  });
  it("needs an allowed input on a personal line", () => {
    const line = {
      id: "p1",
      kind: "framing" as const,
      text: "As an integration lead, this may help.",
    };
    expect(personalisationFindings(line).map((f) => f.code)).toEqual(["personalisation_no_input"]);
    expect(personalisationFindings({ ...line, inputs: role })).toEqual([]);
    expect(
      personalisationFindings({
        ...line,
        text: "Your exchange published a new implementation guide in November.",
        inputs: [{ kind: "public_fact", ref: "sig-1" }],
      }),
    ).toEqual([]);
    expect(
      personalisationFindings({
        ...line,
        text: "You asked us about rejection review timing.",
        inputs: [{ kind: "recipient_provided", ref: "request-1" }],
      }),
    ).toEqual([]);
  });
  it("allows thanks for a request they made, but not one that adds tracking", () => {
    expect(
      personalisationCodes("Thank you for requesting the mapping register.", "framing"),
    ).toEqual([]);
    expect(
      personalisationCodes(
        "Thank you for requesting the mapping register; we saw you also visited our pricing page.",
        "framing",
      ),
    ).toEqual(["tracked_behaviour"]);
  });
  it("gives each finding the neutral suggestion from the fixed table", () => {
    const f = personalisationFindings({
      id: "p2",
      kind: "framing",
      text: "We noticed you visited our pricing page.",
      inputs: [{ kind: "role", ref: "cio" }],
    });
    expect(f).toEqual([
      {
        code: "tracked_behaviour",
        statementId: "p2",
        suggestion: PERSONALISATION_SUGGESTIONS.tracked_behaviour,
      },
    ]);
    for (const s of Object.values(PERSONALISATION_SUGGESTIONS))
      expect(s.length).toBeGreaterThan(20);
  });
  it("records the rules version", () => {
    expect(PERSONALISATION_RULES_VERSION).toBe("personalisation-rules-1");
  });
});
