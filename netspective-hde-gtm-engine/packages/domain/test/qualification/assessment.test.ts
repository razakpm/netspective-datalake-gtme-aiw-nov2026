import { describe, expect, it } from "vitest";
import {
  verifyAssessment,
  type AssessmentDraft,
  type AssessmentVerifyContext,
} from "../../src/qualification/assessment.js";

// Task T053 (spec FR-016 to FR-018).
const context: AssessmentVerifyContext = {
  evidence: [
    { id: "ev1", text: "Pat Example, chief data officer, owns the program budget." },
    { id: "ev2", text: "Onboarding takes weeks." },
  ],
  notes: "On the call Sam Example said the delay is at rejection review.",
  facts: [
    { id: "f1", dimension: "problem", status: "confirmed" },
    { id: "f2", dimension: "impact", status: "hypothesised" },
  ],
  sqlMet: false,
};
const draft = (over: Partial<AssessmentDraft> = {}): AssessmentDraft => ({
  verdict: "defer",
  proposedFacts: [
    {
      dimension: "impact",
      status: "hypothesised",
      value: { text: "Onboarding takes weeks" },
      evidenceIds: ["ev2"],
      contradictoryEvidenceIds: [],
      noteQuotes: [],
      basis: "Stated in the evidence",
    },
  ],
  confirmedFactIds: ["f1"],
  inferences: [],
  unknowns: [],
  ...over,
});
const fact = (over: Record<string, unknown>) => ({ ...draft().proposedFacts[0]!, ...over });

describe("verifyAssessment", () => {
  it("keeps a supported draft", () => {
    const r = verifyAssessment(draft(), context);
    expect(r).toMatchObject({ ok: true, dropped: 0, ruleConflict: false });
  });
  it("rejects the whole draft when a proposed person is in neither the evidence nor the notes", () => {
    const person = fact({
      dimension: "economic_buyer",
      value: { name: "Robin Nobody", role: "Director" },
    });
    expect(verifyAssessment(draft({ proposedFacts: [person] }), context)).toEqual({
      ok: false,
      codes: ["person_not_in_evidence"],
    });
  });
  it("accepts a person named in the evidence or in the notes", () => {
    for (const name of ["Pat Example", "Sam Example"]) {
      const person = fact({
        dimension: "owner",
        value: { name, role: "Director" },
        evidenceIds: ["ev1"],
      });
      expect(verifyAssessment(draft({ proposedFacts: [person] }), context).ok).toBe(true);
    }
  });
  it("drops a proposal with no evidence id and no quote", () => {
    const r = verifyAssessment(draft({ proposedFacts: [fact({ evidenceIds: [] })] }), context);
    expect(r).toMatchObject({ ok: true, dropped: 1, value: { proposedFacts: [] } });
  });
  it("drops a quote that is not in the notes and keeps one that is", () => {
    const r = verifyAssessment(
      draft({
        proposedFacts: [
          fact({
            evidenceIds: [],
            noteQuotes: ["the delay is at rejection review", "a made-up quote"],
          }),
        ],
      }),
      context,
    );
    expect(r).toMatchObject({
      ok: true,
      dropped: 1,
      value: { proposedFacts: [{ noteQuotes: ["the delay is at rejection review"] }] },
    });
  });
  it("drops an evidence id the account does not have, from both lists", () => {
    const r = verifyAssessment(
      draft({
        proposedFacts: [
          fact({ evidenceIds: ["ev2", "foreign"], contradictoryEvidenceIds: ["foreign", "ev1"] }),
        ],
      }),
      context,
    );
    expect(r).toMatchObject({
      ok: true,
      value: { proposedFacts: [{ evidenceIds: ["ev2"], contradictoryEvidenceIds: ["ev1"] }] },
    });
  });
  it("keeps only confirmed fact ids that are stored as confirmed", () => {
    const r = verifyAssessment(draft({ confirmedFactIds: ["f1", "f2", "missing"] }), context);
    expect(r).toMatchObject({ ok: true, value: { confirmedFactIds: ["f1"] }, dropped: 2 });
  });
  it("drops an inference with no known evidence", () => {
    const r = verifyAssessment(
      draft({
        inferences: [
          { statement: "A", evidenceIds: ["ev2"], contradictoryEvidenceIds: [], basis: "b" },
          { statement: "B", evidenceIds: ["foreign"], contradictoryEvidenceIds: [], basis: "b" },
        ],
      }),
      context,
    );
    expect(r).toMatchObject({ ok: true, value: { inferences: [{ statement: "A" }] } });
  });
  it("marks a qualified verdict as a conflict while the rules say not sales-qualified", () => {
    expect(verifyAssessment(draft({ verdict: "qualified" }), context)).toMatchObject({
      ok: true,
      ruleConflict: true,
      value: { verdict: "qualified" },
    });
    expect(
      verifyAssessment(draft({ verdict: "qualified" }), { ...context, sqlMet: true }),
    ).toMatchObject({ ruleConflict: false });
    expect(verifyAssessment(draft({ verdict: "not_qualified" }), context)).toMatchObject({
      ruleConflict: false,
    });
  });
});
