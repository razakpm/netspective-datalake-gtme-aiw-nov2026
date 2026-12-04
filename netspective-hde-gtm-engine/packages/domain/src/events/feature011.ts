import { z } from "zod";
import {
  BUYING_STAGES,
  INTENT_BANDS,
  NBA_ACTIONS,
  NBA_DECISIONS,
  REJECT_REASONS,
} from "../intent/actions.js";

// Feature 011 event payloads (data-model.md "Events"). Identifiers and codes only: no rationale, notes,
// name or address appears in any event. Strict schemas so a text field cannot slip in.

const id = z.string().min(1);

export const IntentAssessedPayload = z
  .object({
    assessment_id: id,
    account_id: id,
    confidence: z.enum(INTENT_BANDS),
    buying_stage: z.enum(BUYING_STAGES),
  })
  .strict();
export const NbaProposedPayload = z
  .object({
    action_id: id,
    account_id: id,
    action: z.enum(NBA_ACTIONS),
    assisted: z.boolean(),
    supersedes: id.nullable(),
  })
  .strict();
export const NbaDecidedPayload = z
  .object({
    action_id: id,
    account_id: id,
    action: z.enum(NBA_ACTIONS),
    decision: z.enum(NBA_DECISIONS),
    reason_code: z.enum(REJECT_REASONS).nullable(),
  })
  .strict();
export const NbaExpiredPayload = z.object({ action_id: id, account_id: id }).strict();
/** `rule` is a removal rule id or `inputs_changed`. */
export const NbaFlaggedPayload = z
  .object({ action_id: id, account_id: id, rule: z.string().regex(/^[a-z_]{1,40}$/) })
  .strict();

export const FEATURE011_EVENT_PAYLOADS = {
  "intent.assessed": IntentAssessedPayload,
  "nba.proposed": NbaProposedPayload,
  "nba.decided": NbaDecidedPayload,
  "nba.expired": NbaExpiredPayload,
  "nba.flagged": NbaFlaggedPayload,
} as const;

export type IntentAssessed = z.infer<typeof IntentAssessedPayload>;
export const toIntentAssessedPayload = (p: IntentAssessed): IntentAssessed =>
  IntentAssessedPayload.parse(p);
export type NbaProposed = z.infer<typeof NbaProposedPayload>;
export const toNbaProposedPayload = (p: NbaProposed): NbaProposed => NbaProposedPayload.parse(p);
export type NbaDecided = z.infer<typeof NbaDecidedPayload>;
export const toNbaDecidedPayload = (p: NbaDecided): NbaDecided => NbaDecidedPayload.parse(p);
export type NbaExpired = z.infer<typeof NbaExpiredPayload>;
export const toNbaExpiredPayload = (p: NbaExpired): NbaExpired => NbaExpiredPayload.parse(p);
export type NbaFlagged = z.infer<typeof NbaFlaggedPayload>;
export const toNbaFlaggedPayload = (p: NbaFlagged): NbaFlagged => NbaFlaggedPayload.parse(p);
