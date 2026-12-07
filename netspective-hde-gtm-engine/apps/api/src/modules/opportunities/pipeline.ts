import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  OPEN_REASONS,
  STAGES,
  canMove,
  closingReasons,
  isClosingStage,
  type ClosingStage,
  type Stage,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, holds, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { getAccount } from "../accounts/index.js";
import { currentFit } from "../icp/index.js";
import { accountQualification, isBuyerSideEvidence } from "../qualification/index.js";
import { isConfirmedReplyExtract } from "../engagement/index.js";
import { isBuyerConfirmedSignal } from "../signals/index.js";
import { auditChange, notFound, refuse, requireHuman } from "./pipeline-actor.js";
import {
  emitOpportunityCreated,
  emitOutcomeRecorded,
  emitProposalSent,
  emitStageChanged,
} from "./pipeline-events.js";
import {
  detailIn,
  opportunityDto,
  valueDto,
  type OpportunityDetailDto,
  type OpportunityDto,
  type ValueDto,
} from "./pipeline-read.js";
import {
  getOpportunity,
  getOutcome,
  insertHistory,
  insertOpportunity,
  insertOutcome,
  insertValue,
  openOpportunityOf,
  updateOpportunity,
} from "./pipeline-store.js";
import { resolveHypotheses } from "./outcomes.js";
import { checkFreeText } from "./text-check.js";

// The pipeline's manual side (feature 012, FR-002, FR-004, FR-005, FR-008, FR-009; research R-03, R-04): a person
// opens an opportunity, moves it (forward to "proposal", backward, or to a closing stage with an outcome) and
// records a buyer-confirmed commercial value. The rules are pure (`canMove`); every success and refusal is
// audited; every free text is checked first; nothing here calls a model or sends a message.

const notes = z.string().min(1).max(300).nullish();
const OutcomeInputSchema = z
  .object({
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
    notes,
  })
  .strict();
export type OutcomeInput = z.infer<typeof OutcomeInputSchema>;
export { OutcomeInputSchema };

export const OpenSchema = z
  .object({
    accountId: z.string().min(1).max(100),
    previousId: z.string().min(1).nullish(),
    // An empty reason is refused as `reason_required` (422), not as a malformed request.
    reasonCode: z.string().max(60),
    notes,
  })
  .strict();
export const MoveSchema = z
  .object({
    to: z.enum(STAGES),
    reasonCode: z.string().max(60),
    notes,
    outcome: OutcomeInputSchema.nullish(),
  })
  .strict();
export const ValueSchema = z
  .object({
    amountMinor: z.number().int().min(0),
    currency: z.string().regex(/^[A-Z]{3}$/),
    evidence: z
      .object({
        kind: z.enum(["qualification_evidence", "buyer_statement", "reply_extract"]),
        id: z.string().min(1),
      })
      .strict(),
    note: notes,
  })
  .strict();

const STATUS: Record<string, number> = {
  opportunity_closed: 409,
  same_stage: 409,
};

export interface PipelineHooks {
  /** Called inside the transaction for each change a CRM should hear about (feature 012 US6). */
  onChange?: (
    tx: Tx,
    change: {
      opportunityId: string;
      kind: "created" | "stage" | "outcome" | "value";
      changeId: string;
    },
  ) => void;
}

export class PipelineService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly hooks: PipelineHooks = {},
  ) {}

  /** A person opens an opportunity (re-engaging a closed one, or recording an excluded account as disqualified). */
  open(actor: CatalogueActor, raw: unknown): OpportunityDto {
    return audited(this.db, actor, "opportunity.open.refused", "opportunity", null, () => {
      requireHuman(actor, "opportunities.edit");
      const input = parseOrThrow(OpenSchema, raw);
      checkFreeTextParts(this.db, { notes: input.notes });
      return this.db.transaction((tx) => {
        if (!getAccount(tx, input.accountId)) throw notFound("unknown_account", "account");
        if (input.reasonCode === "") {
          throw refuse(422, ["reason_required"], "A reason is required.");
        }
        if (!(OPEN_REASONS as readonly string[]).includes(input.reasonCode)) {
          throw refuse(422, ["reason_invalid"], "That reason is not accepted for opening.");
        }
        if (openOpportunityOf(tx, input.accountId)) {
          throw refuse(
            409,
            ["open_opportunity_exists"],
            "This account already has an open opportunity.",
          );
        }
        if (input.previousId) {
          const prev = getOpportunity(tx, input.previousId);
          if (!prev || prev.accountId !== input.accountId || prev.state !== "closed") {
            throw refuse(
              422,
              ["previous_invalid"],
              "The earlier opportunity must be a closed one of this account.",
            );
          }
        }
        const now = nowOf(actor).toISOString();
        const excluded = currentFit(tx, input.accountId).fit === "excluded";
        const id = uuidv7();
        const stage: Stage = excluded ? "disqualified" : "target_identified";
        insertOpportunity(tx, {
          id,
          accountId: input.accountId,
          stage,
          state: excluded ? "closed" : "open",
          offerKey: null,
          paidTypeKey: null,
          ownerUserId: null,
          previousId: input.previousId ?? null,
          flags: excluded ? ["icp_excluded"] : [],
          openedBy: actor.userId as string,
          createdAt: now,
          updatedAt: now,
          closedAt: excluded ? now : null,
        });
        const historyId = uuidv7();
        insertHistory(tx, {
          id: historyId,
          opportunityId: id,
          fromStage: null,
          toStage: stage,
          mode: "manual",
          actorType: "human",
          actorId: actor.userId as string,
          reasonCode: input.reasonCode,
          notes: input.notes ?? null,
          sourceEventId: null,
          occurredAt: now,
          recordedAt: now,
        });
        emitOpportunityCreated(tx, actor, {
          opportunityId: id,
          accountId: input.accountId,
          previousId: input.previousId ?? null,
        });
        this.hooks.onChange?.(tx, { opportunityId: id, kind: "created", changeId: historyId });
        if (excluded) {
          const outcomeId = uuidv7();
          insertOutcome(tx, {
            id: outcomeId,
            opportunityId: id,
            result: "disqualified",
            reasonCode: "icp_excluded",
            notes: null,
            offerKey: null,
            paidTypeKey: null,
            hypotheses: [],
            revisitOn: null,
            correctsId: null,
            correctionReason: null,
            recordedBy: actor.userId as string,
            recordedAt: now,
          });
          emitOutcomeRecorded(tx, actor, {
            outcomeId,
            opportunityId: id,
            accountId: input.accountId,
            result: "disqualified",
            reasonCode: "icp_excluded",
          });
          this.hooks.onChange?.(tx, { opportunityId: id, kind: "outcome", changeId: outcomeId });
        }
        auditChange(
          tx,
          actor,
          "opportunity.open",
          { type: "opportunity", id },
          {
            account_id: input.accountId,
            stage,
            previous_id: input.previousId ?? null,
            reason_code: input.reasonCode,
          },
        );
        return opportunityDto(
          tx,
          getOpportunity(tx, id)!,
          holds(actor, "opportunities.value.read"),
        );
      });
    });
  }

  /** A person moves the stage. A closing stage records the outcome in the same transaction. */
  move(actor: CatalogueActor, id: string, raw: unknown): OpportunityDetailDto {
    return audited(this.db, actor, "opportunity.stage.refused", "opportunity", id, () => {
      requireHuman(actor, "opportunities.edit");
      const input = parseOrThrow(MoveSchema, raw);
      checkFreeTextParts(this.db, { notes: input.notes, outcomeNotes: input.outcome?.notes });
      return this.db.transaction((tx) => {
        const o = getOpportunity(tx, id);
        if (!o) throw notFound("unknown_opportunity", "opportunity");
        const q = accountQualification(tx, o.accountId);
        const decision = canMove(
          o.stage,
          input.to,
          {
            sqlMet: q?.sqlMet ?? false,
            latestOutcome: q?.latestOutcome ?? null,
            reasonCode: input.reasonCode,
          },
          { type: actor.actorType },
        );
        if (!decision.ok) {
          throw refuse(
            decision.code === "human_required" ? 403 : (STATUS[decision.code] ?? 422),
            [decision.code],
            "That move is not allowed.",
          );
        }
        const closing = decision.kind === "close";
        const outcome = input.outcome ?? null;
        if (!closing && outcome) {
          throw refuse(422, ["outcome_not_allowed"], "An outcome is recorded only when closing.");
        }
        if (outcome?.revisitOn && input.to !== "deferred") {
          throw refuse(422, ["revisit_not_allowed"], "A revisit date is only for a deferral.");
        }
        resolveHypotheses(tx, o.accountId, outcome?.hypotheses ?? []);
        const now = nowOf(actor).toISOString();
        const historyId = uuidv7();
        updateOpportunity(
          tx,
          id,
          {
            stage: input.to,
            ...(closing ? { state: "closed" as const, closedAt: now } : {}),
            ...(closing && outcome?.offerKey !== undefined
              ? { offerKey: outcome.offerKey ?? null }
              : {}),
            ...(closing && outcome?.paidTypeKey !== undefined
              ? { paidTypeKey: outcome.paidTypeKey ?? null }
              : {}),
          },
          now,
        );
        insertHistory(tx, {
          id: historyId,
          opportunityId: id,
          fromStage: o.stage,
          toStage: input.to,
          mode: "manual",
          actorType: "human",
          actorId: actor.userId as string,
          reasonCode: input.reasonCode,
          notes: input.notes ?? null,
          sourceEventId: null,
          occurredAt: now,
          recordedAt: now,
        });
        emitStageChanged(tx, actor, {
          opportunityId: id,
          accountId: o.accountId,
          from: o.stage,
          to: input.to,
          mode: "manual",
          reasonCode: input.reasonCode,
        });
        this.hooks.onChange?.(tx, { opportunityId: id, kind: "stage", changeId: historyId });
        const after = getOpportunity(tx, id)!;
        if (input.to === "proposal") {
          emitProposalSent(tx, actor, {
            opportunityId: id,
            accountId: o.accountId,
            offerKey: after.offerKey,
            paidTypeKey: after.paidTypeKey,
          });
        }
        if (closing) {
          const outcomeId = uuidv7();
          insertOutcome(tx, {
            id: outcomeId,
            opportunityId: id,
            result: input.to as ClosingStage,
            reasonCode: input.reasonCode,
            notes: outcome?.notes ?? null,
            offerKey: outcome?.offerKey ?? after.offerKey,
            paidTypeKey: outcome?.paidTypeKey ?? after.paidTypeKey,
            hypotheses: outcome?.hypotheses ?? [],
            revisitOn: outcome?.revisitOn ?? null,
            correctsId: null,
            correctionReason: null,
            recordedBy: actor.userId as string,
            recordedAt: now,
          });
          emitOutcomeRecorded(tx, actor, {
            outcomeId,
            opportunityId: id,
            accountId: o.accountId,
            result: input.to as ClosingStage,
            reasonCode: input.reasonCode,
          });
          this.hooks.onChange?.(tx, { opportunityId: id, kind: "outcome", changeId: outcomeId });
        }
        auditChange(
          tx,
          actor,
          "opportunity.stage.move",
          { type: "opportunity", id },
          {
            from_stage: o.stage,
            to_stage: input.to,
            kind: decision.kind,
            reason_code: input.reasonCode,
          },
        );
        return detailIn(tx, id, holds(actor, "opportunities.value.read"));
      });
    });
  }

  /** A person records a buyer-confirmed commercial value: a new version, with evidence that resolves (R-04). */
  recordValue(actor: CatalogueActor, id: string, raw: unknown): ValueDto {
    return audited(this.db, actor, "opportunity.value.refused", "opportunity", id, () => {
      requireHuman(actor, "opportunities.value.record");
      const input = parseOrThrow(ValueSchema, raw);
      checkFreeTextParts(this.db, { note: input.note });
      return this.db.transaction((tx) => {
        const o = getOpportunity(tx, id);
        if (!o) throw notFound("unknown_opportunity", "opportunity");
        const confirmed =
          input.evidence.kind === "qualification_evidence"
            ? isBuyerSideEvidence(tx, input.evidence.id)
            : input.evidence.kind === "buyer_statement"
              ? isBuyerConfirmedSignal(tx, input.evidence.id)
              : isConfirmedReplyExtract(tx, input.evidence.id);
        if (confirmed === null) {
          throw refuse(422, ["evidence_not_found"], "That evidence could not be found.");
        }
        if (!confirmed) {
          throw refuse(
            422,
            ["evidence_not_buyer_confirmed"],
            "The evidence is not a buyer-confirmed statement.",
          );
        }
        const valueId = uuidv7();
        const now = nowOf(actor).toISOString();
        insertValue(tx, {
          id: valueId,
          opportunityId: id,
          amountMinor: input.amountMinor,
          currency: input.currency,
          evidenceKind: input.evidence.kind,
          evidenceId: input.evidence.id,
          note: input.note ?? null,
          recordedBy: actor.userId as string,
          recordedAt: now,
        });
        this.hooks.onChange?.(tx, { opportunityId: id, kind: "value", changeId: valueId });
        // The audit record names the evidence and the currency, never the amount.
        auditChange(
          tx,
          actor,
          "opportunity.value.record",
          { type: "opportunity", id },
          {
            evidence_kind: input.evidence.kind,
            evidence_id: input.evidence.id,
            currency: input.currency,
          },
        );
        return valueDto({
          id: valueId,
          opportunityId: id,
          amountMinor: input.amountMinor,
          currency: input.currency,
          evidenceKind: input.evidence.kind,
          evidenceId: input.evidence.id,
          note: input.note ?? null,
          recordedBy: actor.userId as string,
          recordedAt: now,
        });
      });
    });
  }
}

/** Run the shared free-text check in a read transaction (it reads the phrase list). */
function checkFreeTextParts(
  db: SqliteDatabase,
  parts: Record<string, string | null | undefined>,
): void {
  db.transaction((tx) => checkFreeText(tx, parts));
}

export { closingReasons, isClosingStage, getOutcome };
