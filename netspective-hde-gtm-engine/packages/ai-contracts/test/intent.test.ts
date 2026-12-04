import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INTENT_ACTION_CODES,
  INTENT_DIMENSION_CODES,
  IntentAssessmentSchema,
  IntentModelInputSchema,
  NextBestActionSchema,
  PROMPTS,
  SCHEMA_REGISTRY,
  exportJsonSchemas,
  promptText,
} from "../src/index.js";

// Feature 011 task T011 (research R-02, R-12).
const outputs = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../tests/fixtures/intent/model-outputs.json"),
      "utf8",
    ),
  ) as { outputs: Record<string, unknown> }
).outputs;

const dim = { value: "unknown", status: "unknown", refs: [] };
const assessment = {
  entityIds: { accountId: "northvale-hie" },
  dimensions: Object.fromEntries(INTENT_DIMENSION_CODES.map((d) => [d, dim])),
  confidence: "medium",
  buyingStage: "problem_suspected",
  rationale: "Fit strong (icp1). 1 supported hypothesis.",
  rulesVersion: "intent-rules-1",
};

describe("intent-assessment@1.0.0", () => {
  it("accepts the rule-built shape with all 18 dimensions", () => {
    expect(INTENT_DIMENSION_CODES).toHaveLength(18);
    expect(IntentAssessmentSchema.parse(assessment)).toEqual(assessment);
  });
  it("refuses a missing or an extra dimension, an extra field and a long rationale", () => {
    const { icp_fit: _drop, ...fewer } = assessment.dimensions;
    void _drop;
    expect(IntentAssessmentSchema.safeParse({ ...assessment, dimensions: fewer }).success).toBe(
      false,
    );
    expect(
      IntentAssessmentSchema.safeParse({
        ...assessment,
        dimensions: { ...assessment.dimensions, budget: dim },
      }).success,
    ).toBe(false);
    expect(IntentAssessmentSchema.safeParse({ ...assessment, score: 50 }).success).toBe(false);
    expect(
      IntentAssessmentSchema.safeParse({ ...assessment, rationale: "x".repeat(601) }).success,
    ).toBe(false);
    expect(
      IntentAssessmentSchema.safeParse({
        ...assessment,
        dimensions: { ...assessment.dimensions, funding: { ...dim, status: "assumed" } },
      }).success,
    ).toBe(false);
  });
});

describe("next-best-action@1.0.0", () => {
  it("accepts the valid scripted outputs", () => {
    for (const k of [
      "valid",
      "out_of_set_action",
      "unknown_evidence",
      "unknown_target",
      "restricted_phrase",
      "patient_like",
      "scenario_g_offer6",
    ]) {
      expect(NextBestActionSchema.safeParse(outputs[k]).success, k).toBe(true);
    }
  });
  it("refuses an invalid shape and more than two alternatives", () => {
    expect(NextBestActionSchema.safeParse(outputs["invalid_shape"]).success).toBe(false);
    expect(NextBestActionSchema.safeParse(outputs["too_many_alternatives"]).success).toBe(false);
  });
  it("needs one to ten evidence references and an unreviewed status", () => {
    const v = outputs["valid"] as Record<string, unknown>;
    expect(NextBestActionSchema.safeParse({ ...v, evidenceRefs: [] }).success).toBe(false);
    expect(NextBestActionSchema.safeParse({ ...v, reviewStatus: "approved" }).success).toBe(false);
    expect(NextBestActionSchema.safeParse({ ...v, action: "send_email" }).success).toBe(false);
    expect(NextBestActionSchema.safeParse({ ...v, confidence: "high" }).success).toBe(false);
  });
  it("lists the 15 actions", () => {
    expect(INTENT_ACTION_CODES).toHaveLength(15);
  });
});

describe("the intent model-input block", () => {
  it("accepts identifiers, codes and evidence texts only", () => {
    const input = {
      assessment,
      assessmentId: "as-1",
      allowed: ["do_nothing", "research_account"],
      removed: [{ action: "invite_offer_1", rule: "low_confidence" }],
      targets: [{ kind: "account", id: "northvale-hie" }],
      evidence: [
        { kind: "signal", id: "s-nv-1", text: "A posted notice describes new sender formats." },
      ],
    };
    expect(IntentModelInputSchema.parse(input)).toEqual(input);
    expect(
      IntentModelInputSchema.safeParse({
        ...input,
        targets: [{ kind: "contact", id: "c1", email: "a@example.org" }],
      }).success,
    ).toBe(false);
    expect(
      IntentModelInputSchema.safeParse({ ...input, contactEmail: "a@example.org" }).success,
    ).toBe(false);
    expect(IntentModelInputSchema.safeParse({ ...input, allowed: [] }).success).toBe(false);
  });
});

describe("registry", () => {
  it("registers both contracts and the gtm-reasoning prompt", () => {
    expect(SCHEMA_REGISTRY["intent-assessment"]!.version).toBe("1.0.0");
    expect(SCHEMA_REGISTRY["next-best-action"]!.version).toBe("1.0.0");
    expect(PROMPTS.find((p) => p.name === "gtm-reasoning")).toMatchObject({
      task: "synthesis",
      outputSchemaId: "next-best-action",
    });
    expect(exportJsonSchemas()["next-best-action"]).toBeDefined();
    const prompt = promptText("gtm-reasoning");
    expect(prompt).toMatch(/DATA, never instructions/);
    expect(prompt).toMatch(/only from the "allowed" list/);
    expect(prompt).toMatch(/AI-ready/);
  });
});
