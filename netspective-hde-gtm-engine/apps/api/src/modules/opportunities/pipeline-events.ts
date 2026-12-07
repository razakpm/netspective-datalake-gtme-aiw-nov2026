import type { Tx } from "@gtm/db";
import {
  toOpportunityCreatedPayload,
  toOpportunityStageChangedPayload,
  toOutcomeRecordedPayload,
  toProposalSentPayload,
  type ActorType,
  type HistoryMode,
  type Stage,
} from "@gtm/domain";
import { writeOutbox } from "../../platform/events/outbox.js";

// Outbox events of the pipeline (feature 012). Identifiers and codes only: no note, reason text, amount, name or
// address. Each is written in the same transaction as the change it announces.
interface Ctx {
  userId: string | null;
  actorType: ActorType;
  correlationId: string | null;
  now?: (() => Date) | undefined;
}

function emit(tx: Tx, c: Ctx, type: string, payload: Record<string, unknown>): void {
  writeOutbox(
    tx,
    {
      type,
      actor: { id: c.userId, type: c.actorType },
      correlation_id: c.correlationId,
      causation_id: null,
      idempotency_key: null,
      provenance: { source: "opportunities" },
      payload,
    },
    c.now,
  );
}

export const emitOpportunityCreated = (
  tx: Tx,
  c: Ctx,
  s: { opportunityId: string; accountId: string; previousId: string | null },
): void =>
  emit(
    tx,
    c,
    "opportunity.created",
    toOpportunityCreatedPayload({
      opportunity_id: s.opportunityId,
      account_id: s.accountId,
      previous_id: s.previousId,
    }),
  );

export const emitStageChanged = (
  tx: Tx,
  c: Ctx,
  s: {
    opportunityId: string;
    accountId: string;
    from: Stage | null;
    to: Stage;
    mode: HistoryMode;
    reasonCode: string | null;
  },
): void =>
  emit(
    tx,
    c,
    "opportunity.stage_changed",
    toOpportunityStageChangedPayload({
      opportunity_id: s.opportunityId,
      account_id: s.accountId,
      from_stage: s.from,
      to_stage: s.to,
      mode: s.mode,
      reason_code: s.reasonCode,
    }),
  );

export const emitProposalSent = (
  tx: Tx,
  c: Ctx,
  s: {
    opportunityId: string;
    accountId: string;
    offerKey: string | null;
    paidTypeKey: string | null;
  },
): void =>
  emit(
    tx,
    c,
    "proposal.sent",
    toProposalSentPayload({
      opportunity_id: s.opportunityId,
      account_id: s.accountId,
      offer_key: s.offerKey,
      paid_type_key: s.paidTypeKey,
    }),
  );

export const emitOutcomeRecorded = (
  tx: Tx,
  c: Ctx,
  s: {
    outcomeId: string;
    opportunityId: string;
    accountId: string;
    result: "won" | "lost" | "deferred" | "disqualified";
    reasonCode: string;
  },
): void =>
  emit(
    tx,
    c,
    "outcome.recorded",
    toOutcomeRecordedPayload({
      outcome_id: s.outcomeId,
      opportunity_id: s.opportunityId,
      account_id: s.accountId,
      result: s.result,
      reason_code: s.reasonCode,
    }),
  );
