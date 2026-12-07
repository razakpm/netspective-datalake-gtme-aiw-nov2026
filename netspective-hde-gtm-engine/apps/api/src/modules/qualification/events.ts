import type { Tx } from "@gtm/db";
import {
  toEconomicBuyerIdentifiedPayload,
  toFundingPathConfirmedPayload,
  toProblemValidatedPayload,
  toQualificationUpdatedPayload,
  toScopingCallRecordedPayload,
  type ActorType,
} from "@gtm/domain";
import { writeOutbox } from "../../platform/events/outbox.js";

// Outbox events of the qualification module (feature 008). Identifiers only: no name, note, reason,
// statement, text, date or amount. Each is written in the same transaction as the change it announces.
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
      provenance: { source: "qualification" },
      payload,
    },
    c.now,
  );
}

interface Subject {
  qualificationId: string;
  accountId: string;
  offerId: string;
}
const subject = (s: Subject) => ({
  qualification_id: s.qualificationId,
  account_id: s.accountId,
  offer_id: s.offerId,
});

export const emitProblemValidated = (tx: Tx, c: Ctx, s: Subject): void =>
  emit(tx, c, "problem.validated", toProblemValidatedPayload(subject(s)));
export const emitEconomicBuyerIdentified = (tx: Tx, c: Ctx, s: Subject): void =>
  emit(tx, c, "economic_buyer.identified", toEconomicBuyerIdentifiedPayload(subject(s)));
export const emitFundingPathConfirmed = (tx: Tx, c: Ctx, s: Subject): void =>
  emit(tx, c, "funding_path.confirmed", toFundingPathConfirmedPayload(subject(s)));
export const emitQualificationUpdated = (
  tx: Tx,
  c: Ctx,
  s: {
    qualificationId: string;
    offerId: string;
    sqlMet: boolean;
    outcome: "qualified" | "not_qualified" | "defer" | null;
    ruleVersionNo: number;
  },
): void =>
  emit(
    tx,
    c,
    "qualification.updated",
    toQualificationUpdatedPayload({
      qualification_id: s.qualificationId,
      offer_id: s.offerId,
      sql_met: s.sqlMet,
      outcome: s.outcome,
      rule_version_no: s.ruleVersionNo,
    }),
  );

/** Feature 012 (research R-13): a scoping call was recorded. Identifiers only. */
export const emitScopingCallRecorded = (
  tx: Tx,
  c: Ctx,
  s: { scopingCallId: string; qualificationId: string; accountId: string },
): void =>
  emit(
    tx,
    c,
    "scoping_call.recorded",
    toScopingCallRecordedPayload({
      scoping_call_id: s.scopingCallId,
      qualification_id: s.qualificationId,
      account_id: s.accountId,
    }),
  );
