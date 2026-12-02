import { z } from "zod";
import { BandSchema } from "./research.js";

// Feature 008 (spec FR-016 to FR-019, research R-07; constitution I, II, VIII, X, XI): the qualification
// assessment draft. Strict everywhere. The model can propose only `hypothesised` or `unknown`; there is no
// `confirmed` or `none` in the schema, so a confirming output fails validation as a whole. It names the
// facts a person has already confirmed by identifier only (it has no field in which to word one), lists the
// contradicting evidence next to every proposal and inference, and has no field for a price, a decision or
// reasoning. Nothing here is trusted until the deterministic verifier in packages/domain has checked it.

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const code = z.string().regex(/^[a-z0-9_-]{1,60}$/);
const text = (max: number) => z.string().min(1).max(max);

export const QUALIFICATION_DIMENSIONS = [
  "problem",
  "impact",
  "owner",
  "champion",
  "economic_buyer",
  "urgency",
  "funding_path",
  "scope",
  "evidence_available",
  "next_step",
] as const;
const FACT_ROWS = [...QUALIFICATION_DIMENSIONS, "budget_owner"] as const;
const FUNDING_CATEGORIES = [
  "state_program_funds",
  "data_ai_budget",
  "grant",
  "operating_budget",
  "other",
] as const;
const PERSON_DIMENSIONS: readonly string[] = ["owner", "champion", "economic_buyer"];

/** What the model is given: identifiers, the eleven facts as data, the findings and the evidence records. */
export const QualificationModelInputSchema = z
  .object({
    qualificationId: identifier,
    accountId: identifier,
    offerKey: z.string().regex(/^[a-z0-9-]{1,80}$/),
    facts: z
      .array(
        z
          .object({
            dimension: z.enum(FACT_ROWS),
            status: z.enum(["confirmed", "hypothesised", "unknown", "none"]),
            text: text(300).optional(),
          })
          .strict(),
      )
      .max(11),
    findings: z.string().max(6000),
    evidence: z
      .array(z.object({ id: identifier, topic: code, status: code, text: text(1000) }).strict())
      .max(100),
  })
  .strict();

const PersonValue = z.object({ name: text(120), role: text(120) }).strict();
const CategoryValue = z.object({ category: z.enum(FUNDING_CATEGORIES) }).strict();
const TextValue = z.object({ text: text(300) }).strict();

const ProposedFactSchema = z
  .object({
    dimension: z.enum(QUALIFICATION_DIMENSIONS),
    status: z.enum(["hypothesised", "unknown"]),
    value: z.union([PersonValue, CategoryValue, TextValue]).optional(),
    evidenceIds: z.array(identifier).max(10),
    contradictoryEvidenceIds: z.array(identifier).max(10),
    noteQuotes: z.array(text(300)).max(5),
    basis: z.string().max(300),
  })
  .strict()
  .superRefine((fact, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", path: ["value"], message });
    if (fact.status === "unknown") {
      if (fact.value !== undefined) fail("an unknown fact has no value");
      return;
    }
    if (fact.value === undefined) return fail("a hypothesised fact needs a value");
    if (fact.basis.length === 0) {
      ctx.addIssue({ code: "custom", path: ["basis"], message: "a hypothesis needs a basis" });
    }
    const shape = "name" in fact.value ? "person" : "category" in fact.value ? "category" : "text";
    const wanted = PERSON_DIMENSIONS.includes(fact.dimension)
      ? "person"
      : fact.dimension === "funding_path"
        ? "category"
        : "text";
    if (shape !== wanted) fail(`the value of ${fact.dimension} must be a ${wanted}`);
  });

export const QualificationAssessmentSchema = z
  .object({
    entityIds: z.object({ qualificationId: identifier, accountId: identifier }).strict(),
    verdict: z.enum(["qualified", "not_qualified", "defer"]),
    proposedFacts: z.array(ProposedFactSchema).max(20),
    /** Facts a person already confirmed, by identifier. The wording comes from the stored fact. */
    confirmedFactIds: z.array(identifier).max(40),
    inferences: z
      .array(
        z
          .object({
            statement: text(300),
            evidenceIds: z.array(identifier).min(1).max(10),
            contradictoryEvidenceIds: z.array(identifier).max(10),
            basis: text(200),
          })
          .strict(),
      )
      .max(12),
    unknowns: z.array(text(300)).max(15),
    confidence: BandSchema,
    rationale: text(300),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

export type QualificationModelInput = z.infer<typeof QualificationModelInputSchema>;
export type QualificationAssessment = z.infer<typeof QualificationAssessmentSchema>;
export type ProposedFact = z.infer<typeof ProposedFactSchema>;
