// The ten qualification dimensions and the constants around them (feature 008, spec FR-002, research R-02).
// The budget owner is a linked eleventh fact row inside the funding path, not an eleventh dimension.
// The lists, the reason keys and the wording are hypotheses (open question #56).

export const DIMENSIONS = [
  "problem",
  "impact",
  "owner",
  "champion",
  "economic_buyer",
  "urgency",
  "funding_path",
  "scope",
  "evidence_available",
  "next_step",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const BUDGET_OWNER = "budget_owner" as const;
export const FACT_ROWS = [...DIMENSIONS, BUDGET_OWNER] as const;
export type FactRow = (typeof FACT_ROWS)[number];

export const PERSON_DIMENSIONS = ["owner", "champion", "economic_buyer", "budget_owner"] as const;
/** Facts whose confirmation needs a statement by someone at the buyer organisation (spec FR-003). */
export const BUYER_STATEMENT_DIMENSIONS = [
  "economic_buyer",
  "owner",
  "budget_owner",
  "funding_path",
  "problem",
] as const;

export const FACT_STATUSES = ["confirmed", "hypothesised", "unknown", "none"] as const;
export type FactStatus = (typeof FACT_STATUSES)[number];
export const SOURCES = ["workshop", "call", "email"] as const;
export type Source = (typeof SOURCES)[number];
export const QUALIFICATION_OUTCOMES = ["qualified", "not_qualified", "defer"] as const;
export type QualificationOutcomeKind = (typeof QUALIFICATION_OUTCOMES)[number];
export const REASON_KEYS = [
  "pain_not_material",
  "no_clear_owner",
  "no_funding_path",
  "timing_not_established",
  "procurement_friction",
  "existing_solution_adequate",
  "outside_icp",
  "delivery_capability_mismatch",
  "no_response",
  "other",
] as const;
export type ReasonKey = (typeof REASON_KEYS)[number];
export const FUNDING_CATEGORIES = [
  "state_program_funds",
  "data_ai_budget",
  "grant",
  "operating_budget",
  "other",
] as const;
export type FundingCategory = (typeof FUNDING_CATEGORIES)[number];
export const CONDITION_KEYS = [
  "economic_buyer_named_confirmed",
  "funding_confirmed_in_session",
  "pilot_owner_named_confirmed",
  "budget_owner_named_confirmed",
] as const;
export type ConditionKey = (typeof CONDITION_KEYS)[number];

export const DIMENSION_LABELS: Record<FactRow, string> = {
  problem: "Problem",
  impact: "Impact",
  owner: "Owner",
  champion: "Champion",
  economic_buyer: "Economic buyer",
  urgency: "Urgency",
  funding_path: "Funding path",
  scope: "Scope",
  evidence_available: "Evidence available",
  next_step: "Next step",
  budget_owner: "Data or AI budget owner",
};

export const REASON_LABELS: Record<ReasonKey, string> = {
  pain_not_material: "Pain not material",
  no_clear_owner: "No clear owner",
  no_funding_path: "No funding path",
  timing_not_established: "Timing not established",
  procurement_friction: "Procurement friction",
  existing_solution_adequate: "Existing solution adequate",
  outside_icp: "Outside ICP",
  delivery_capability_mismatch: "Delivery capability mismatch",
  no_response: "No response",
  other: "Other",
};

export const CONDITION_LABELS: Record<ConditionKey, string> = {
  economic_buyer_named_confirmed: "A named economic buyer, confirmed by the buyer organisation",
  funding_confirmed_in_session:
    "A funding path confirmed in the workshop or a later call with the buyer",
  pilot_owner_named_confirmed: "A named pilot owner, confirmed by the buyer organisation",
  budget_owner_named_confirmed:
    "An identified data or AI budget owner, named and confirmed by the buyer organisation",
};

export const FUNDING_CATEGORY_LABELS: Record<FundingCategory, string> = {
  state_program_funds: "State program funds",
  data_ai_budget: "Data or AI budget",
  grant: "Grant",
  operating_budget: "Operating budget",
  other: "Other",
};

export const isDimension = (value: string): value is Dimension =>
  (DIMENSIONS as readonly string[]).includes(value);
export const isFactRow = (value: string): value is FactRow =>
  (FACT_ROWS as readonly string[]).includes(value);
export const isPersonDimension = (value: string): boolean =>
  (PERSON_DIMENSIONS as readonly string[]).includes(value);
export const needsBuyerStatement = (value: string): boolean =>
  (BUYER_STATEMENT_DIMENSIONS as readonly string[]).includes(value);
