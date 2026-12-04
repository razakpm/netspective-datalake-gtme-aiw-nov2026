import { z } from "zod";

// Feature 011 (research R-02, R-06, R-12; constitution I, II, X, XI): two contracts.
//  - `intent-assessment@1.0.0` is the strict shape of the RULE-BUILT assessment (no model produces it). It is
//    validated on every write and is the data block the GTM Reasoning Agent receives.
//  - `next-best-action@1.0.0` is what the assistant may return: one action from the allowed set, up to two
//    alternatives, the four-part explanation and the evidence it cites. `reviewStatus` is always "unreviewed";
//    nothing in it confirms a fact, sends, books, suppresses or approves.
// The vocabularies mirror `@gtm/domain` (intent/actions.ts); a test in apps/api pins them equal.

const identifier = z.string().regex(/^[A-Za-z0-9_:.-]{1,80}$/);
const text = (max: number) => z.string().min(1).max(max);

export const INTENT_ACTION_CODES = [
  "do_nothing",
  "research_account",
  "verify_icp",
  "enrich_stakeholder",
  "request_artifact",
  "invite_offer_1",
  "invite_offer_6",
  "offer_offer_5",
  "schedule_call",
  "request_qualification_info",
  "prepare_brief",
  "prepare_paid_scope",
  "alert_service_lead",
  "suppress_contact",
  "disqualify_or_defer",
] as const;

export const INTENT_DIMENSION_CODES = [
  "icp_fit",
  "problem_category",
  "external_evidence",
  "first_party_engagement",
  "buyer_confirmed_pain",
  "owner",
  "champion",
  "economic_buyer",
  "urgency",
  "funding",
  "capability",
  "offer_fit",
  "delivery_capacity",
  "supporting_evidence",
  "contradictory_evidence",
  "buying_stage",
  "confidence",
  "rationale",
] as const;

export const INTENT_EVIDENCE_STATUSES = [
  "buyer_confirmed",
  "observed",
  "derived_interpretation",
  "ai_hypothesis",
  "unverified_assumption",
  "contradictory",
  "unknown",
] as const;

export const INTENT_REF_KINDS = [
  "account",
  "signal",
  "hypothesis",
  "icp_assessment",
  "qualification_fact",
  "evaluation",
  "workshop",
  "engagement_event",
  "offer",
  "capacity",
  "recommendation",
  "suppression",
  "extract",
] as const;

export const IntentRefSchema = z
  .object({ kind: z.enum(INTENT_REF_KINDS), id: identifier })
  .strict();

export const IntentDimensionValueSchema = z
  .object({
    /** A code or a short label (never free text from a buyer): e.g. "strong", "confirmed", "3 signals". */
    value: z.string().max(200),
    status: z.enum(INTENT_EVIDENCE_STATUSES),
    refs: z.array(IntentRefSchema).max(50),
  })
  .strict();

export const IntentAssessmentSchema = z
  .object({
    entityIds: z.object({ accountId: identifier }).strict(),
    dimensions: z
      .object(
        Object.fromEntries(INTENT_DIMENSION_CODES.map((d) => [d, IntentDimensionValueSchema])) as {
          [K in (typeof INTENT_DIMENSION_CODES)[number]]: typeof IntentDimensionValueSchema;
        },
      )
      .strict(),
    confidence: z.enum(["low", "medium", "high"]),
    buyingStage: z.enum([
      "not_a_target",
      "no_signal",
      "problem_suspected",
      "problem_confirmed",
      "engaged",
      "qualifying",
      "scoping",
      "deferred",
    ]),
    rationale: text(600),
    rulesVersion: z.string().regex(/^intent-rules-\d+$/),
  })
  .strict();

export const NextBestActionSchema = z
  .object({
    entityIds: z.object({ accountId: identifier, assessmentId: identifier }).strict(),
    action: z.enum(INTENT_ACTION_CODES),
    target: z
      .object({ kind: z.enum(["account", "contact", "stakeholder_role"]), id: identifier })
      .strict(),
    alternatives: z
      .array(z.object({ action: z.enum(INTENT_ACTION_CODES), reason: text(300) }).strict())
      .max(2),
    why: z
      .object({ this: text(300), now: text(300), person: text(300), wouldChange: text(300) })
      .strict(),
    evidenceRefs: z.array(IntentRefSchema).min(1).max(10),
    reviewStatus: z.literal("unreviewed"),
  })
  .strict();

/**
 * What the assistant is given (the `intent` model-input block): the assessment, the allowed actions, the
 * removed actions with their rule, the contact and role targets by id, and the evidence records as kind, id
 * and a short approved text. No address, name, reply text or form text.
 */
export const IntentModelInputSchema = z
  .object({
    assessment: IntentAssessmentSchema,
    assessmentId: identifier,
    allowed: z.array(z.enum(INTENT_ACTION_CODES)).min(1),
    removed: z
      .array(z.object({ action: z.enum(INTENT_ACTION_CODES), rule: z.string().max(40) }).strict())
      .max(15),
    targets: z
      .array(
        z
          .object({ kind: z.enum(["account", "contact", "stakeholder_role"]), id: identifier })
          .strict(),
      )
      .max(50),
    evidence: z
      .array(
        z
          .object({ kind: z.enum(INTENT_REF_KINDS), id: identifier, text: z.string().max(1000) })
          .strict(),
      )
      .max(60),
  })
  .strict();

export type IntentAssessmentOutput = z.infer<typeof IntentAssessmentSchema>;
export type NextBestActionOutput = z.infer<typeof NextBestActionSchema>;
export type IntentModelInput = z.infer<typeof IntentModelInputSchema>;
