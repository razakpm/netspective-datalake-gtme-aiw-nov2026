import { describe, expect, it } from "vitest";
import {
  ELIGIBILITY_REASONS,
  ELIGIBILITY_RULE_VERSION,
  evaluateEligibility,
  type EligibilityFacts,
} from "../../src/index.js";

// Feature 009 task T043 (research R-08).
const clean = (): EligibilityFacts => ({
  accountSuppressed: false,
  contactSuppressed: false,
  optOuts: [],
  consent: "none",
  permittedBasis: true,
  fit: "strong",
  personalEmail: false,
  erased: false,
  country: "US",
  coveredJurisdictions: ["US"],
});
const ALONE: Record<string, Partial<EligibilityFacts>> = {
  account_suppressed: { accountSuppressed: true },
  contact_suppressed: { contactSuppressed: true },
  unsubscribed: { optOuts: [{ kind: "unsubscribe", recordedAt: "2026-12-01T00:00:00Z" }] },
  permission_refused: { consent: "not_given" },
  account_excluded: { fit: "excluded" },
  fit_not_priority: { fit: "weak" },
  personal_email: { personalEmail: true },
  contact_erased: { erased: true },
  hard_bounce: { optOuts: [{ kind: "hard_bounce", recordedAt: "2026-12-01T00:00:00Z" }] },
  complaint: { optOuts: [{ kind: "complaint", recordedAt: "2026-12-01T00:00:00Z" }] },
  jurisdiction_not_covered: { country: "CA" },
};

describe("evaluateEligibility", () => {
  it("passes a clean recipient, listing every rule as a check", () => {
    const r = evaluateEligibility(clean());
    expect(r).toMatchObject({ eligible: true, reasons: [], ruleVersion: ELIGIBILITY_RULE_VERSION });
    expect(r.checks.map((c) => c.rule)).toEqual([...ELIGIBILITY_REASONS]);
    expect(r.checks.every((c) => c.result === "pass" && c.fact.length > 0)).toBe(true);
  });
  it.each(Object.entries(ALONE))("gives %s alone", (reason, over) => {
    const r = evaluateEligibility({ ...clean(), ...over });
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual([reason]);
    expect(r.checks.find((c) => c.rule === reason)?.result).toBe("fail");
  });
  it("lists every reason in the fixed order for every pair and a sample of three or more", () => {
    const keys = Object.keys(ALONE);
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = ALONE[keys[i]!]!;
        const b = ALONE[keys[j]!]!;
        const merged = {
          ...clean(),
          ...a,
          ...b,
          optOuts: [...(a.optOuts ?? []), ...(b.optOuts ?? [])],
        };
        if (a.fit && b.fit) continue; // fit is one value: excluded and weak cannot both hold
        const r = evaluateEligibility(merged);
        expect(r.reasons).toEqual(
          ELIGIBILITY_REASONS.filter((x) => x === keys[i] || x === keys[j]),
        );
      }
    }
    const many = evaluateEligibility({
      ...clean(),
      accountSuppressed: true,
      erased: true,
      country: null,
      optOuts: [
        { kind: "complaint", recordedAt: "2026-12-01T00:00:00Z" },
        { kind: "unsubscribe", recordedAt: "2026-11-01T00:00:00Z" },
      ],
    });
    expect(many.reasons).toEqual([
      "account_suppressed",
      "unsubscribed",
      "contact_erased",
      "complaint",
      "jurisdiction_not_covered",
    ]);
    expect(many.checks.find((c) => c.rule === "unsubscribed")?.recordedOn).toBe("2026-11-01");
  });
  it("applies the clarified permission rule", () => {
    expect(
      evaluateEligibility({ ...clean(), consent: "none", permittedBasis: true }).eligible,
    ).toBe(true);
    expect(
      evaluateEligibility({ ...clean(), consent: "given", permittedBasis: false }).eligible,
    ).toBe(true);
    expect(
      evaluateEligibility({ ...clean(), consent: "not_given", permittedBasis: true }).reasons,
    ).toEqual(["permission_refused"]);
    expect(
      evaluateEligibility({ ...clean(), consent: "none", permittedBasis: false }).reasons,
    ).toEqual(["permission_refused"]);
  });
  it("treats an unknown country and one outside the policy as not covered", () => {
    expect(evaluateEligibility({ ...clean(), country: null }).reasons).toEqual([
      "jurisdiction_not_covered",
    ]);
    expect(evaluateEligibility({ ...clean(), coveredJurisdictions: [] }).reasons).toEqual([
      "jurisdiction_not_covered",
    ]);
  });
  it("has no input through which a reason can be turned off", () => {
    const withOverride = {
      ...clean(),
      personalEmail: true,
      override: true,
      assistantSays: "include",
    } as EligibilityFacts;
    expect(evaluateEligibility(withOverride).reasons).toEqual(["personal_email"]);
  });
});
