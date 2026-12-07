import { z } from "zod";
import { CLOSING_STAGES, HISTORY_MODES, STAGES } from "../pipeline/stages.js";

// Feature 012 event payloads (data-model.md "Events"). Identifiers and codes only: no note, reason text,
// name, address, amount or rationale appears in any event. Strict schemas so a text field cannot slip in.
// The two events added to owning modules (`scoping_call.recorded`, `workshop.no_show`) live in feature008.ts
// and feature007.ts.

const id = z.string().min(1);
const code = z.string().regex(/^[a-z0-9_]{1,60}$/);

export const OpportunityCreatedPayload = z
  .object({ opportunity_id: id, account_id: id, previous_id: id.nullable() })
  .strict();
export const OpportunityStageChangedPayload = z
  .object({
    opportunity_id: id,
    account_id: id,
    from_stage: z.enum(STAGES).nullable(),
    to_stage: z.enum(STAGES),
    mode: z.enum(HISTORY_MODES),
    reason_code: code.nullable(),
  })
  .strict();
export const ProposalSentPayload = z
  .object({
    opportunity_id: id,
    account_id: id,
    offer_key: id.nullable(),
    paid_type_key: id.nullable(),
  })
  .strict();
export const OutcomeRecordedPayload = z
  .object({
    outcome_id: id,
    opportunity_id: id,
    account_id: id,
    result: z.enum(CLOSING_STAGES),
    reason_code: code,
  })
  .strict();
export const ExperimentDecidedPayload = z
  .object({
    experiment_id: id,
    decision: z.enum(["pass", "fail", "inconclusive", "extend"]),
    fallback: z.enum(["prioritise_offer6_icp2", "benchmark_or_program_scoping"]).nullable(),
  })
  .strict();

export const FEATURE012_EVENT_PAYLOADS = {
  "opportunity.created": OpportunityCreatedPayload,
  "opportunity.stage_changed": OpportunityStageChangedPayload,
  "proposal.sent": ProposalSentPayload,
  "outcome.recorded": OutcomeRecordedPayload,
  "experiment.decided": ExperimentDecidedPayload,
} as const;

export type OpportunityCreated = z.infer<typeof OpportunityCreatedPayload>;
export const toOpportunityCreatedPayload = (p: OpportunityCreated): OpportunityCreated =>
  OpportunityCreatedPayload.parse(p);
export type OpportunityStageChanged = z.infer<typeof OpportunityStageChangedPayload>;
export const toOpportunityStageChangedPayload = (
  p: OpportunityStageChanged,
): OpportunityStageChanged => OpportunityStageChangedPayload.parse(p);
export type ProposalSent = z.infer<typeof ProposalSentPayload>;
export const toProposalSentPayload = (p: ProposalSent): ProposalSent =>
  ProposalSentPayload.parse(p);
export type OutcomeRecorded = z.infer<typeof OutcomeRecordedPayload>;
export const toOutcomeRecordedPayload = (p: OutcomeRecorded): OutcomeRecorded =>
  OutcomeRecordedPayload.parse(p);
export type ExperimentDecided = z.infer<typeof ExperimentDecidedPayload>;
export const toExperimentDecidedPayload = (p: ExperimentDecided): ExperimentDecided =>
  ExperimentDecidedPayload.parse(p);
