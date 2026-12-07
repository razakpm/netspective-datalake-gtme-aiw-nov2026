// Feature 012 stages (FR-001) and reason lists (research R-03). The order, the reason lists and the flag
// codes are labelled hypotheses (open question #61).

export const OPEN_STAGES = [
  "target_identified",
  "researched",
  "icp_matched",
  "hypothesis_formed",
  "engaged",
  "offer_requested",
  "session_booked",
  "session_held",
  "problem_validated",
  "qualified",
  "scoping",
  "proposal",
] as const;
export const CLOSING_STAGES = ["won", "lost", "deferred", "disqualified"] as const;
export const STAGES = [...OPEN_STAGES, ...CLOSING_STAGES] as const;
export type OpenStage = (typeof OPEN_STAGES)[number];
export type ClosingStage = (typeof CLOSING_STAGES)[number];
export type Stage = (typeof STAGES)[number];

/** Position in the order; closing stages come after every open stage. */
export const stageIndex = (stage: Stage): number => STAGES.indexOf(stage);
export const isClosingStage = (stage: string): stage is ClosingStage =>
  (CLOSING_STAGES as readonly string[]).includes(stage);
export const isStage = (value: string): value is Stage =>
  (STAGES as readonly string[]).includes(value);

export const LOST_REASONS = [
  "no_budget",
  "no_economic_buyer",
  "chose_competitor",
  "chose_internal",
  "no_decision",
  "timing",
  "scope_mismatch",
  "other",
] as const;
export const DEFERRED_REASONS = [
  "no_economic_buyer",
  "no_funding_path",
  "timing",
  "capacity",
  "waiting_on_buyer",
  "other",
] as const;
export const DISQUALIFIED_REASONS = [
  "icp_excluded",
  "no_problem",
  "not_reachable",
  "duplicate",
  "other",
] as const;
export const WON_REASONS = ["scope_agreed", "other"] as const;
export const BACKWARD_REASONS = ["correction", "buyer_regressed", "other"] as const;

/** The reason codes allowed for a move to the given closing stage. */
export function closingReasons(stage: ClosingStage): readonly string[] {
  switch (stage) {
    case "won":
      return WON_REASONS;
    case "lost":
      return LOST_REASONS;
    case "deferred":
      return DEFERRED_REASONS;
    case "disqualified":
      return DISQUALIFIED_REASONS;
  }
}

/** Reasons accepted when a person opens (or re-opens) an opportunity. */
export const OPEN_REASONS = ["new_interest", "re_engaged", "other"] as const;

/** Reasons accepted on a forward move to an open stage (a person always gives one, FR-004). */
export const FORWARD_REASONS = ["progress", "buyer_confirmed", "other"] as const;

export const OPPORTUNITY_FLAGS = ["icp_excluded", "trigger_corrected"] as const;
export type OpportunityFlag = (typeof OPPORTUNITY_FLAGS)[number];

export const HISTORY_MODES = ["auto", "inferred", "backfilled", "manual"] as const;
export type HistoryMode = (typeof HISTORY_MODES)[number];
