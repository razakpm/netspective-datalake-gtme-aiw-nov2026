import { z } from "zod";

// Feature 008 event payloads (data-model.md "Events"). Identifiers and codes only: no name, note, reason,
// statement, text, date or amount appears in any event. Strict schemas so a text field cannot slip in.

const id = z.string().min(1);
const qualified = { qualification_id: id, account_id: id, offer_id: id };

export const ProblemValidatedPayload = z.object(qualified).strict();
export const EconomicBuyerIdentifiedPayload = z.object(qualified).strict();
export const FundingPathConfirmedPayload = z.object(qualified).strict();
export const QualificationUpdatedPayload = z
  .object({
    qualification_id: id,
    offer_id: id,
    sql_met: z.boolean(),
    outcome: z.enum(["qualified", "not_qualified", "defer"]).nullable(),
    rule_version_no: z.number().int().min(1),
  })
  .strict();
export const ScopeRequestedPayload = z
  .object({
    scope_request_id: id,
    qualification_id: id,
    offer_id: id,
    engagement_type_key: id,
  })
  .strict();

/** Added by feature 012 (research R-13): a scoping call was recorded. Identifiers only. */
export const ScopingCallRecordedPayload = z
  .object({ scoping_call_id: id, qualification_id: id, account_id: id })
  .strict();

export const FEATURE008_EVENT_PAYLOADS = {
  "problem.validated": ProblemValidatedPayload,
  "economic_buyer.identified": EconomicBuyerIdentifiedPayload,
  "funding_path.confirmed": FundingPathConfirmedPayload,
  "qualification.updated": QualificationUpdatedPayload,
  "scope.requested": ScopeRequestedPayload,
  "scoping_call.recorded": ScopingCallRecordedPayload,
} as const;

export type ProblemValidated = z.infer<typeof ProblemValidatedPayload>;
export const toProblemValidatedPayload = (p: ProblemValidated): ProblemValidated =>
  ProblemValidatedPayload.parse(p);
export type EconomicBuyerIdentified = z.infer<typeof EconomicBuyerIdentifiedPayload>;
export const toEconomicBuyerIdentifiedPayload = (
  p: EconomicBuyerIdentified,
): EconomicBuyerIdentified => EconomicBuyerIdentifiedPayload.parse(p);
export type FundingPathConfirmed = z.infer<typeof FundingPathConfirmedPayload>;
export const toFundingPathConfirmedPayload = (p: FundingPathConfirmed): FundingPathConfirmed =>
  FundingPathConfirmedPayload.parse(p);
export type QualificationUpdated = z.infer<typeof QualificationUpdatedPayload>;
export const toQualificationUpdatedPayload = (p: QualificationUpdated): QualificationUpdated =>
  QualificationUpdatedPayload.parse(p);
export type ScopeRequested = z.infer<typeof ScopeRequestedPayload>;
export const toScopeRequestedPayload = (p: ScopeRequested): ScopeRequested =>
  ScopeRequestedPayload.parse(p);
export type ScopingCallRecorded = z.infer<typeof ScopingCallRecordedPayload>;
export const toScopingCallRecordedPayload = (p: ScopingCallRecorded): ScopingCallRecorded =>
  ScopingCallRecordedPayload.parse(p);
