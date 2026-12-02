import { describe, expect, it } from "vitest";
import { engagementTypeForOffer, validateScope } from "../../src/qualification/scope.js";

// Task T039 (spec FR-020 to FR-022, SC-007).
const sprint = {
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: ["Sender A", "Sender B"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};
const audit = { ...sprint, sources: ["Source system A"], senders: [] };
const codes = (r: ReturnType<typeof validateScope>) => (r.ok ? [] : r.codes);

describe("engagementTypeForOffer", () => {
  it("follows the offer", () => {
    expect(engagementTypeForOffer("offer-1")).toBe("sender_readiness_sprint");
    expect(engagementTypeForOffer("offer-6")).toBe("input_audit");
    expect(engagementTypeForOffer("offer-5")).toBeNull();
  });
});

describe("Sender Readiness Sprint", () => {
  const v = (c: unknown, offer = "offer-1") => validateScope("sender_readiness_sprint", offer, c);
  it("accepts formats, sources, senders, a use case and an environment", () => {
    expect(v(sprint).ok).toBe(true);
  });
  it("applies the list limits", () => {
    expect(v({ ...sprint, formats: Array.from({ length: 13 }, (_, i) => `format ${i}`) }).ok).toBe(
      false,
    );
    expect(v({ ...sprint, sources: Array.from({ length: 9 }, (_, i) => `source ${i}`) }).ok).toBe(
      false,
    );
    expect(v({ ...sprint, senders: Array.from({ length: 21 }, (_, i) => `sender ${i}`) }).ok).toBe(
      false,
    );
    expect(v({ ...sprint, useCase: "u".repeat(301) }).ok).toBe(false);
    expect(v({ ...sprint, environment: "e".repeat(121) }).ok).toBe(false);
  });
  it("is refused for an Offer 6 workshop", () => {
    expect(codes(v(sprint, "offer-6"))).toContain("engagement_type_mismatch");
  });
});

describe("Input Audit", () => {
  const v = (c: unknown, offer = "offer-6") => validateScope("input_audit", offer, c);
  it("accepts one use case and one or two sources, and senders may be empty", () => {
    expect(v(audit).ok).toBe(true);
    expect(v({ ...audit, sources: ["A source", "B source"] }).ok).toBe(true);
  });
  it("refuses three sources, no source, two use cases and no use case", () => {
    expect(codes(v({ ...audit, sources: ["A a", "B b", "C c"] }))).toContain("sources_limit");
    expect(codes(v({ ...audit, sources: [] }))).toContain("sources_limit");
    expect(codes(v({ ...audit, useCase: ["One case", "Two case"] }))).toContain("use_case_limit");
    expect(codes(v({ ...audit, useCase: undefined }))).toContain("use_case_limit");
  });
  it("is refused for an Offer 1 workshop", () => {
    expect(codes(v(audit, "offer-1"))).toContain("engagement_type_mismatch");
  });
});

describe("what a scope request may not say", () => {
  const v = (over: Record<string, unknown>) =>
    validateScope("sender_readiness_sprint", "offer-1", { ...sprint, ...over });
  it.each([
    ["useCase", "Fixed fee of $20,000", "price_stated"],
    ["useCase", "Includes a discount", "price_stated"],
    ["useCase", "Staffed with two engineers", "staffing_stated"],
    ["useCase", "With a 99.9% SLA", "service_level_stated"],
    ["useCase", "Includes a warranty", "warranty_stated"],
    ["useCase", "We guarantee success", "guarantee_stated"],
  ])("refuses %s text %s", (field, text, code) => {
    expect(codes(v({ [field]: text }))).toContain(code);
  });
  it("refuses an environment that is a link, a host, an address or a credential", () => {
    for (const environment of ["https://intake.example.org", "10.0.0.5", "password: not-real"]) {
      expect(codes(v({ environment }))).toContain("environment_not_accepted");
    }
    expect(v({ environment: "non-production, read-only" }).ok).toBe(true);
  });
  it("refuses a field that holds a price, staffing, service level or warranty", () => {
    for (const field of ["amount", "price", "fee", "staff", "sla", "warranty"]) {
      expect(codes(v({ [field]: "x" }))).toContain("unknown_field");
    }
  });
});
