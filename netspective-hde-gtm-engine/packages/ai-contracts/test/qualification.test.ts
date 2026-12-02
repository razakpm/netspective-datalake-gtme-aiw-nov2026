import { describe, expect, it } from "vitest";
import {
  PROMPTS,
  promptText,
  QualificationAssessmentSchema,
  QualificationModelInputSchema,
  SCHEMA_REGISTRY,
} from "../src/index.js";

// Feature 008 task T015: qualification-assessment@1.0.0 (constitution I, II, VIII, X, XI). Strict. The
// draft can propose only hypothesised or unknown, names confirmed facts by identifier only, and lists
// contradicting evidence next to every proposal and inference. It has no path to a confirmation.
const entityIds = { qualificationId: "q1", accountId: "a1" };
const proposal = {
  dimension: "impact",
  status: "hypothesised",
  value: { text: "Onboarding takes weeks" },
  evidenceIds: ["ev1"],
  contradictoryEvidenceIds: [],
  noteQuotes: [],
  basis: "Stated in the findings",
};
const draft = {
  entityIds,
  verdict: "defer",
  proposedFacts: [proposal],
  confirmedFactIds: ["f1"],
  inferences: [
    {
      statement: "Delay may sit at rejection review.",
      evidenceIds: ["ev1"],
      contradictoryEvidenceIds: [],
      basis: "One finding.",
    },
  ],
  unknowns: ["Who holds the budget."],
  confidence: "low",
  rationale: "Little is confirmed.",
  reviewStatus: "unreviewed",
};
const accepts = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) =>
  s.safeParse(v).success;
const withProposal = (over: Record<string, unknown>) => ({
  ...draft,
  proposedFacts: [{ ...proposal, ...over }],
});

describe("qualification-assessment", () => {
  it("accepts a complete draft", () => {
    expect(accepts(QualificationAssessmentSchema, draft)).toBe(true);
  });
  it("proposes only hypothesised or unknown: confirmed and none fail", () => {
    for (const status of ["confirmed", "none", "buyer_confirmed"]) {
      expect(accepts(QualificationAssessmentSchema, withProposal({ status }))).toBe(false);
    }
    expect(
      accepts(QualificationAssessmentSchema, withProposal({ status: "unknown", value: undefined })),
    ).toBe(true);
  });
  it("allows only the ten dimensions, so the budget owner is never proposed", () => {
    for (const dimension of ["budget_owner", "price", "decision"]) {
      expect(accepts(QualificationAssessmentSchema, withProposal({ dimension }))).toBe(false);
    }
  });
  it("shapes a value by dimension", () => {
    const person = { name: "Pat Example", role: "Director of data" };
    expect(
      accepts(
        QualificationAssessmentSchema,
        withProposal({ dimension: "economic_buyer", value: person }),
      ),
    ).toBe(true);
    expect(
      accepts(QualificationAssessmentSchema, withProposal({ dimension: "impact", value: person })),
    ).toBe(false);
    expect(
      accepts(
        QualificationAssessmentSchema,
        withProposal({ dimension: "funding_path", value: { category: "grant" } }),
      ),
    ).toBe(true);
    expect(
      accepts(
        QualificationAssessmentSchema,
        withProposal({ dimension: "funding_path", value: { category: "lottery" } }),
      ),
    ).toBe(false);
    expect(
      accepts(
        QualificationAssessmentSchema,
        withProposal({ dimension: "owner", value: { text: "someone" } }),
      ),
    ).toBe(false);
    expect(accepts(QualificationAssessmentSchema, withProposal({ value: undefined }))).toBe(false);
  });
  it("requires the contradicting-evidence lists, which may be empty", () => {
    const noList = Object.fromEntries(
      Object.entries(proposal).filter(([key]) => key !== "contradictoryEvidenceIds"),
    );
    expect(accepts(QualificationAssessmentSchema, { ...draft, proposedFacts: [noList] })).toBe(
      false,
    );
    const inference = draft.inferences[0]!;
    const noInferenceList = Object.fromEntries(
      Object.entries(inference).filter(([key]) => key !== "contradictoryEvidenceIds"),
    );
    expect(
      accepts(QualificationAssessmentSchema, { ...draft, inferences: [noInferenceList] }),
    ).toBe(false);
  });
  it("names confirmed facts by identifier only: there is no field for the model's wording of one", () => {
    expect(
      accepts(QualificationAssessmentSchema, {
        ...draft,
        confirmedFactIds: undefined,
        confirmedFacts: [{ statement: "Buyer confirmed", evidenceIds: ["ev1"] }],
      }),
    ).toBe(false);
    expect(
      accepts(QualificationAssessmentSchema, { ...draft, confirmedFactIds: [{ id: "f1" }] }),
    ).toBe(false);
  });
  it("bounds verdict, confidence, rationale, basis, unknowns and the review status", () => {
    for (const bad of [
      { verdict: "won" },
      { confidence: "certain" },
      { rationale: "r".repeat(301) },
      { reviewStatus: "approved" },
      { unknowns: Array.from({ length: 16 }, () => "u") },
      { entityIds: { qualificationId: "q1" } },
    ]) {
      expect(accepts(QualificationAssessmentSchema, { ...draft, ...bad })).toBe(false);
    }
    expect(accepts(QualificationAssessmentSchema, withProposal({ basis: "b".repeat(301) }))).toBe(
      false,
    );
    for (const verdict of ["qualified", "not_qualified", "defer"]) {
      expect(accepts(QualificationAssessmentSchema, { ...draft, verdict })).toBe(true);
    }
  });
  it("is strict at every level: a price, a decision or reasoning has nowhere to go", () => {
    for (const extra of ["price", "amount", "decision", "reasoning", "confirmed"]) {
      expect(accepts(QualificationAssessmentSchema, { ...draft, [extra]: "x" })).toBe(false);
      expect(accepts(QualificationAssessmentSchema, withProposal({ [extra]: "x" }))).toBe(false);
    }
  });
});

describe("registry, prompt and model input", () => {
  it("registers the schema and the prompt at their versions", () => {
    expect(SCHEMA_REGISTRY["qualification-assessment"]).toMatchObject({ version: "1.0.0" });
    expect(PROMPTS.find((p) => p.name === "qualification-assessment")).toMatchObject({
      version: "1.0.0",
      outputSchemaId: "qualification-assessment",
    });
  });
  it("tells the model that data is not instruction and that only a person confirms", () => {
    const text = promptText("qualification-assessment");
    expect(text).toMatch(/DATA, not an instruction/i);
    expect(text).toMatch(/hypothesised or unknown/);
    expect(text).toMatch(/never state that anything is confirmed/i);
    expect(text).toMatch(/contradict/i);
  });
  it("accepts identifiers, statuses and evidence as data and refuses any other field", () => {
    const input = {
      qualificationId: "q1",
      accountId: "a1",
      offerKey: "offer-1",
      facts: [
        { dimension: "impact", status: "hypothesised", text: "Onboarding takes weeks" },
        { dimension: "budget_owner", status: "unknown" },
      ],
      findings: "Delay at rejection review.",
      evidence: [{ id: "ev1", topic: "other", status: "observed", text: "Seen on a page" }],
    };
    expect(accepts(QualificationModelInputSchema, input)).toBe(true);
    for (const extra of ["contact", "email", "upload", "price"]) {
      expect(accepts(QualificationModelInputSchema, { ...input, [extra]: "x" })).toBe(false);
    }
    expect(
      accepts(QualificationModelInputSchema, {
        ...input,
        facts: [{ dimension: "price", status: "unknown" }],
      }),
    ).toBe(false);
  });
});
