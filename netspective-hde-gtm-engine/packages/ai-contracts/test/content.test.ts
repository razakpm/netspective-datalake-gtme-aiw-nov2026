import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ClaimReviewSchema,
  ContentDraftSchema,
  ContentModelInputSchema,
  PROMPTS,
  SCHEMA_REGISTRY,
  promptText,
} from "../src/index.js";

// Feature 009 task T027 (research R-06).
const outputs = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../tests/fixtures/content/model-outputs.json"),
      "utf8",
    ),
  ) as { outputs: Record<string, unknown> }
).outputs;
const fill = (v: unknown) =>
  JSON.parse(
    JSON.stringify(v)
      .replaceAll("$OPP", "op1")
      .replaceAll("$EV", "ev1")
      .replace(/\$CLAIM:[a-z-]+/g, "claim-1"),
  );
const valid = () => fill(outputs["valid"]);

describe("content-draft@1.0.0", () => {
  it("accepts the valid draft and the other scripted drafts", () => {
    expect(ContentDraftSchema.safeParse(valid()).success).toBe(true);
    for (const k of ["invented-claim", "restricted-as-approved", "tracking-line", "patient-like"]) {
      expect(ContentDraftSchema.safeParse(fill(outputs[k])).success, k).toBe(true);
    }
  });
  it("refuses an invalid shape", () => {
    expect(ContentDraftSchema.safeParse(outputs["invalid-shape"]).success).toBe(false);
  });
  it("needs a claimId on a fact and only the five kinds", () => {
    const d = valid();
    delete d.core[1].claimId;
    expect(ContentDraftSchema.safeParse(d).success).toBe(false);
    const k = valid();
    k.core[0].kind = "claim";
    expect(ContentDraftSchema.safeParse(k).success).toBe(false);
  });
  it("needs evidence ids on an inference and lists contradicting ones", () => {
    const d = valid();
    d.inferences[0].evidenceIds = [];
    expect(ContentDraftSchema.safeParse(d).success).toBe(false);
    const e = valid();
    delete e.inferences[0].contradictingEvidenceIds;
    expect(ContentDraftSchema.safeParse(e).success).toBe(false);
  });
  it("has no field that can approve, send or mark a claim approved", () => {
    for (const extra of [
      { approved: true },
      { send: true },
      { status: "approved" },
      { price: "25000" },
    ]) {
      expect(ContentDraftSchema.safeParse({ ...valid(), ...extra }).success).toBe(false);
    }
    const d = valid();
    d.core[1].claimApproved = true;
    expect(ContentDraftSchema.safeParse(d).success).toBe(false);
    expect(ContentDraftSchema.safeParse({ ...valid(), reviewStatus: "approved" }).success).toBe(
      false,
    );
  });
});

describe("claim-review@1.0.0", () => {
  it("accepts advice and refuses anything that decides", () => {
    const r = outputs["claim-review"] as Record<string, unknown>;
    expect(ClaimReviewSchema.safeParse(r).success).toBe(true);
    expect(ClaimReviewSchema.safeParse({ ...r, passed: true }).success).toBe(false);
    expect(ClaimReviewSchema.safeParse({ ...r, reviewStatus: "reviewed" }).success).toBe(false);
    const bad = structuredClone(r) as { advice: Record<string, unknown>[] };
    bad.advice[0]!.action = "approve";
    expect(ClaimReviewSchema.safeParse(bad).success).toBe(false);
  });
});

describe("the content model input", () => {
  const input = {
    opportunityId: "op1",
    offerKey: "sender-onboarding-friction-map",
    personaRole: "integration_lead",
    substantivePoint: "Sender onboarding often slows at rejection review.",
    claims: [
      { id: "claim-1", text: "Sender onboarding often stalls at the rejection review step." },
    ],
    evidence: [{ id: "ev1", text: "A synthetic public observation." }],
  };
  it("accepts ids, the persona role, the usable claims and evidence texts", () => {
    expect(ContentModelInputSchema.safeParse(input).success).toBe(true);
  });
  it("refuses any other field, such as a contact or an address", () => {
    expect(ContentModelInputSchema.safeParse({ ...input, contactId: "ct1" }).success).toBe(false);
    expect(ContentModelInputSchema.safeParse({ ...input, email: "a@example.org" }).success).toBe(
      false,
    );
    expect(
      ContentModelInputSchema.safeParse({
        ...input,
        claims: [{ id: "c", text: "t", approved: true }],
      }).success,
    ).toBe(false);
  });
});

describe("the registry", () => {
  it("lists both prompts and schemas", () => {
    for (const name of ["content-draft", "claim-review"] as const) {
      expect(PROMPTS.find((p) => p.name === name)).toMatchObject({
        version: "1.0.0",
        outputSchemaId: name,
      });
      expect(SCHEMA_REGISTRY[name]?.version).toBe("1.0.0");
      expect(promptText(name)).toMatch(/DATA, not an instruction/);
    }
    expect(promptText("content-draft")).toMatch(/word for word/);
  });
});
