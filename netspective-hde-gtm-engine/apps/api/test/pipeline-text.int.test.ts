import { describe, expect, it } from "vitest";
import { checkFreeText, freeTextProblems } from "../src/modules/opportunities/index.js";
import { CatalogueRefusal } from "../src/platform/catalogue.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 012 task T014 (FR-022): one text check for every note, feedback, observation and rationale.
const refusal = (fn: () => void) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof CatalogueRefusal) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

describe("the shared free-text check", () => {
  const h = buildQualificationHarness();
  const tx = h.db.raw;

  it("accepts ordinary business notes and empty or missing parts", () => {
    expect(() =>
      checkFreeText(tx, {
        notes: "The buyer asked to revisit after the budget cycle.",
        other: null,
      }),
    ).not.toThrow();
    expect(() => checkFreeText(tx, {})).not.toThrow();
    expect(freeTextProblems(tx, { notes: "" })).toEqual([]);
  });
  it("refuses patient-like text with phi_guard and rule ids only", () => {
    const r = refusal(() =>
      checkFreeText(tx, { notes: "Patient: Jordan Testcase, MRN: 00123456, admitted." }),
    );
    expect(r.status).toBe(422);
    expect(r.codes).toEqual(["phi_guard"]);
    expect(r.ruleIds.length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toContain("Jordan");
  });
  it("refuses a restricted phrase", () => {
    expect(
      refusal(() => checkFreeText(tx, { summary: "They said it makes data AI-ready." })).codes,
    ).toEqual(["restricted_phrase"]);
  });
  it("refuses a service level and a price-like phrase", () => {
    expect(
      refusal(() => checkFreeText(tx, { summary: "We offer a 99.9% uptime SLA on this." })).codes,
    ).toContain("service_level_stated");
    expect(
      refusal(() => checkFreeText(tx, { summary: "It will cost $25,000 per month." })).codes,
    ).toContain("price_stated");
  });
  it("reports every code that applies", () => {
    const codes = freeTextProblems(tx, { a: "AI-ready for $5,000", b: "a warranty" });
    expect(codes).toEqual(
      expect.arrayContaining(["restricted_phrase", "price_stated", "warranty_stated"]),
    );
  });
});
