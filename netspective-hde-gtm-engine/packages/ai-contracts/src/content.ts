import { z } from "zod";
import { BandSchema } from "./research.js";

// Feature 009 (research R-06; constitution VIII, IX, X, XI): two advisory contracts. `content-draft@1.0.0`
// drafts the three parts of a content version as statements; `claim-review@1.0.0` advises on one version.
// Strict everywhere, `reviewStatus` is always "unreviewed", and no field can approve, send, mark a claim
// approved or carry a price. A fact must name a claim id from the supplied list; the deterministic checker
// and the verifier in packages/domain decide, never the model.

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const code = z.string().regex(/^[a-z0-9_-]{1,60}$/);
const text = (max: number) => z.string().min(1).max(max);

/** What the model is given: identifiers, the persona role, the usable claims and evidence texts as data. */
export const ContentModelInputSchema = z
  .object({
    opportunityId: identifier,
    offerKey: z.string().regex(/^[a-z0-9-]{1,80}$/),
    personaRole: code,
    substantivePoint: text(500),
    claims: z.array(z.object({ id: identifier, text: text(600) }).strict()).max(50),
    evidence: z.array(z.object({ id: identifier, text: text(1000) }).strict()).max(50),
  })
  .strict();

const DraftStatementSchema = z
  .object({
    ref: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    kind: z.enum(["substantive", "fact", "framing", "question", "cta"]),
    text: text(600),
    claimId: identifier.optional(),
    inputs: z
      .array(
        z
          .object({
            kind: z.enum(["role", "public_fact", "recipient_provided"]),
            ref: z.string().min(1).max(200),
          })
          .strict(),
      )
      .max(5)
      .optional(),
  })
  .strict()
  .refine((s) => s.kind !== "fact" || s.claimId !== undefined, {
    message: "a fact needs a claimId from the supplied claims",
    path: ["claimId"],
  });

export const ContentDraftSchema = z
  .object({
    entityIds: z.object({ opportunityId: identifier }).strict(),
    core: z.array(DraftStatementSchema).min(1).max(20),
    persona: z.array(DraftStatementSchema).max(20),
    account: z.array(DraftStatementSchema).max(20),
    /** Statements that are inferences, with the evidence for and against them. */
    inferences: z
      .array(
        z
          .object({
            statementRef: z.string().regex(/^[a-z0-9_-]{1,40}$/),
            evidenceIds: z.array(identifier).min(1).max(10),
            contradictingEvidenceIds: z.array(identifier).max(10),
          })
          .strict(),
      )
      .max(20),
    unknowns: z.array(text(300)).max(10),
    confidence: BandSchema,
    rationale: text(300),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

export const ClaimReviewSchema = z
  .object({
    entityIds: z.object({ assetId: identifier, versionNo: z.number().int().min(1) }).strict(),
    advice: z
      .array(
        z
          .object({
            statementRef: z.string().regex(/^[a-z0-9_-]{1,40}$/),
            action: z.enum(["suggest_claim", "reword_to_claim", "remove"]),
            claimId: identifier.optional(),
            rewording: text(600).optional(),
            note: text(300),
          })
          .strict(),
      )
      .max(40),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

export type ContentModelInput = z.infer<typeof ContentModelInputSchema>;
export type ContentDraft = z.infer<typeof ContentDraftSchema>;
export type DraftStatement = z.infer<typeof DraftStatementSchema>;
export type ClaimReview = z.infer<typeof ClaimReviewSchema>;
