import { z } from "zod";
import { BandSchema } from "./research.js";

// Feature 010 (research R-11, R-12; constitution X, XI): the Reply Agent's two advisory contracts.
// `reply-classification@1.0.0` suggests one category and extracts buyer statements, each quoting the reply;
// `reply-draft@1.0.0` drafts an answer as statements of feature 009's five kinds. Strict everywhere,
// `reviewStatus` is always "unreviewed", and no field can confirm, suppress, approve or send. The model is given
// only the reply id and the reply's new text (the `reply` model-input block): never an address or a name.

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const text = (max: number) => z.string().min(1).max(max);

export const REPLY_CLASSIFICATION_CATEGORIES = [
  "interested",
  "question",
  "not_now",
  "wrong_person",
  "not_interested",
  "unsubscribe_request",
  "out_of_office",
  "auto_reply",
  "other",
] as const;

export const REPLY_EXTRACT_KINDS = [
  "problem",
  "impact",
  "owner",
  "champion",
  "economic_buyer",
  "timing",
  "funding",
  "referral",
  "next_step",
] as const;

/** What the model is given: the reply id and its new text, as one data block. Nothing else. */
export const ReplyModelInputSchema = z
  .object({ replyId: identifier, newText: z.string().max(20_000) })
  .strict();

export const ReplyExtractSchema = z
  .object({
    kind: z.enum(REPLY_EXTRACT_KINDS),
    text: text(300),
    /** Exact words from the reply's new text. */
    quote: text(300),
  })
  .strict();

export const ReplyClassificationSchema = z
  .object({
    entityIds: z.object({ replyId: identifier }).strict(),
    category: z.enum(REPLY_CLASSIFICATION_CATEGORIES),
    confidence: BandSchema,
    rationale: text(300),
    extracts: z.array(ReplyExtractSchema).max(12),
    injectionSuspected: z.boolean(),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

const ReplyDraftStatementSchema = z
  .object({
    ref: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    kind: z.enum(["substantive", "fact", "framing", "question", "cta"]),
    text: text(600),
    claimId: identifier.optional(),
  })
  .strict()
  .refine((s) => s.kind !== "fact" || s.claimId !== undefined, {
    message: "a fact needs a claimId from the supplied claims",
    path: ["claimId"],
  });

export const ReplyDraftSchema = z
  .object({
    entityIds: z.object({ replyId: identifier }).strict(),
    statements: z.array(ReplyDraftStatementSchema).min(1).max(12),
    rationale: text(300),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

export type ReplyCategoryValue = (typeof REPLY_CLASSIFICATION_CATEGORIES)[number];
export type ReplyExtractKind = (typeof REPLY_EXTRACT_KINDS)[number];
export type ReplyModelInput = z.infer<typeof ReplyModelInputSchema>;
export type ReplyExtract = z.infer<typeof ReplyExtractSchema>;
export type ReplyClassification = z.infer<typeof ReplyClassificationSchema>;
export type ReplyDraft = z.infer<typeof ReplyDraftSchema>;
export type ReplyDraftStatement = z.infer<typeof ReplyDraftStatementSchema>;
