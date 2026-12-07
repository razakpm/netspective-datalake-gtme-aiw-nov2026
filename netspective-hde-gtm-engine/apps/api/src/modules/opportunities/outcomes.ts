import type { SqliteDatabase, Tx } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { isConfirmedReplyExtract } from "../engagement/index.js";
import { hypothesisSource } from "../hypotheses/index.js";
import { isBuyerSideEvidence } from "../qualification/index.js";
import { isBuyerConfirmedSignal } from "../signals/index.js";
import { auditChange, notFound, refuse, requireHuman } from "./pipeline-actor.js";
import { emitOutcomeRecorded } from "./pipeline-events.js";
import { feedbackDto, outcomeDto, type FeedbackDto, type OutcomeDto } from "./pipeline-read.js";
import {
  getOpportunity,
  getOutcome,
  insertOutcome,
  listOutcomes,
  type FeedbackRow,
} from "./pipeline-store.js";
import type { PipelineHooks } from "./pipeline.js";
import { checkFreeText } from "./text-check.js";

// Outcomes, corrections and feedback (feature 012, FR-018 to FR-022; research R-06). Outcomes cite hypotheses as
// material for feature 004's review and never change one: nothing here writes a hypothesis table. Corrections are new
// rows. Every free text is checked first and every success and refusal is audited with codes only.

export const CorrectionSchema = z
  .object({
    correctsId: z.string().min(1),
    correctionReason: z.string().min(3).max(300),
    offerKey: z.string().min(1).max(60).nullish(),
    paidTypeKey: z.string().min(1).max(60).nullish(),
    hypotheses: z
      .array(
        z
          .object({ hypothesisId: z.string().min(1), verdict: z.enum(["validated", "rejected"]) })
          .strict(),
      )
      .max(20)
      .optional(),
    revisitOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
    notes: z.string().min(1).max(300).nullish(),
  })
  .strict();
const Ref = z.object({ kind: z.string().min(1).max(60), id: z.string().min(1).max(100) }).strict();
export const FeedbackSchema = z
  .object({
    subjectKind: z.enum(["offer", "workshop", "proposal", "outcome"]),
    subjectId: z.string().min(1).max(100),
    source: z.enum(["buyer_statement", "internal_observation"]),
    summary: z.string().min(1).max(500),
    evidenceRefs: z.array(Ref).max(10).optional(),
  })
  .strict();

/** Each hypothesis must exist and belong to the opportunity's account; nothing is written to it. */
export function resolveHypotheses(
  tx: Tx,
  accountId: string,
  list: readonly { hypothesisId: string }[],
): void {
  for (const h of list) {
    const src = hypothesisSource(tx, h.hypothesisId);
    if (!src) throw refuse(422, ["hypothesis_not_found"], "A hypothesis could not be found.");
    if (src.accountId !== accountId) {
      throw refuse(
        422,
        ["hypothesis_account_mismatch"],
        "A hypothesis belongs to another account.",
      );
    }
  }
}

const RESOLVERS: Record<string, (tx: Tx, id: string) => boolean | null> = {
  qualification_evidence: isBuyerSideEvidence,
  buyer_statement: isBuyerConfirmedSignal,
  reply_extract: isConfirmedReplyExtract,
};

export class OutcomeService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly hooks: PipelineHooks = {},
  ) {}

  /** A correction of the closing outcome: a new row that keeps the result and reason, with the earlier row kept. */
  correct(actor: CatalogueActor, opportunityId: string, raw: unknown): OutcomeDto {
    return audited(this.db, actor, "outcome.correct.refused", "opportunity", opportunityId, () => {
      requireHuman(actor, "opportunities.edit");
      const input = parseOrThrow(CorrectionSchema, raw);
      return this.db.transaction((tx) => {
        const o = getOpportunity(tx, opportunityId);
        if (!o) throw notFound("unknown_opportunity", "opportunity");
        checkFreeText(tx, { notes: input.notes, correctionReason: input.correctionReason });
        const earlier = getOutcome(tx, input.correctsId);
        if (!earlier || earlier.opportunityId !== opportunityId) {
          throw refuse(
            422,
            ["unknown_outcome"],
            "That outcome could not be found on this opportunity.",
          );
        }
        if (input.revisitOn && earlier.result !== "deferred") {
          throw refuse(422, ["revisit_not_allowed"], "A revisit date is only for a deferral.");
        }
        resolveHypotheses(tx, o.accountId, input.hypotheses ?? []);
        const id = uuidv7();
        const now = nowOf(actor).toISOString();
        insertOutcome(tx, {
          id,
          opportunityId,
          result: earlier.result,
          reasonCode: earlier.reasonCode,
          notes: input.notes ?? null,
          offerKey: input.offerKey === undefined ? earlier.offerKey : (input.offerKey ?? null),
          paidTypeKey:
            input.paidTypeKey === undefined ? earlier.paidTypeKey : (input.paidTypeKey ?? null),
          hypotheses: input.hypotheses ?? earlier.hypotheses,
          revisitOn: input.revisitOn ?? earlier.revisitOn,
          correctsId: earlier.id,
          correctionReason: input.correctionReason,
          recordedBy: actor.userId as string,
          recordedAt: now,
        });
        emitOutcomeRecorded(tx, actor, {
          outcomeId: id,
          opportunityId,
          accountId: o.accountId,
          result: earlier.result,
          reasonCode: earlier.reasonCode,
        });
        auditChange(
          tx,
          actor,
          "outcome.correct",
          { type: "opportunity", id: opportunityId },
          {
            outcome_id: id,
            corrects_id: earlier.id,
            result: earlier.result,
          },
        );
        return outcomeDto(listOutcomes(tx, opportunityId).find((x) => x.id === id)!);
      });
    });
  }

  /**
   * Feedback about an offer, session, proposal or outcome. It is `buyer_confirmed` only when it is a buyer statement
   * that cites at least one piece of evidence that resolves to a buyer-confirmed statement; otherwise it is `observed`.
   */
  recordFeedback(actor: CatalogueActor, opportunityId: string, raw: unknown): FeedbackDto {
    return audited(this.db, actor, "feedback.record.refused", "opportunity", opportunityId, () => {
      requireHuman(actor, "opportunities.edit");
      const input = parseOrThrow(FeedbackSchema, raw);
      return this.db.transaction((tx) => {
        const o = getOpportunity(tx, opportunityId);
        if (!o) throw notFound("unknown_opportunity", "opportunity");
        checkFreeText(tx, { summary: input.summary });
        const refs = input.evidenceRefs ?? [];
        for (const ref of refs) {
          const resolver = RESOLVERS[ref.kind];
          if (!resolver)
            throw refuse(422, ["evidence_kind_unknown"], "That evidence kind is not known.");
          const confirmed = resolver(tx, ref.id);
          if (confirmed === null)
            throw refuse(422, ["evidence_not_found"], "That evidence could not be found.");
          if (input.source === "buyer_statement" && !confirmed) {
            throw refuse(
              422,
              ["evidence_not_buyer_confirmed"],
              "The evidence is not a buyer-confirmed statement.",
            );
          }
        }
        const status: FeedbackRow["evidenceStatus"] =
          input.source === "buyer_statement" && refs.length > 0 ? "buyer_confirmed" : "observed";
        const id = uuidv7();
        const now = nowOf(actor).toISOString();
        tx.prepare(
          `INSERT INTO feedback (id, opportunity_id, subject_kind, subject_id, source, evidence_status, summary,
             evidence_refs_json, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          opportunityId,
          input.subjectKind,
          input.subjectId,
          input.source,
          status,
          input.summary,
          JSON.stringify(refs),
          actor.userId as string,
          now,
        );
        auditChange(
          tx,
          actor,
          "feedback.record",
          { type: "opportunity", id: opportunityId },
          {
            feedback_id: id,
            subject_kind: input.subjectKind,
            evidence_status: status,
          },
        );
        return feedbackDto({
          id,
          opportunityId,
          subjectKind: input.subjectKind,
          subjectId: input.subjectId,
          source: input.source,
          evidenceStatus: status,
          summary: input.summary,
          evidenceRefs: refs,
          recordedBy: actor.userId as string,
          recordedAt: now,
        });
      });
    });
  }
}
