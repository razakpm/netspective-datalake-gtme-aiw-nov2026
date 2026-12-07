import type { ExperimentEvaluation } from "./evaluate.js";

// Who may decide an experiment, and what (FR-015, FR-016, SC-002, research R-07). Pure. The caller checks the
// restricted `experiments.decide` right. A decision is always a person's: "pass" is refused unless every criterion
// is met, with no override, and a fallback is only a recorded suggestion (it changes no rule, ICP or offer).

export const EXPERIMENT_DECISIONS = ["pass", "fail", "inconclusive", "extend"] as const;
export type ExperimentDecision = (typeof EXPERIMENT_DECISIONS)[number];
export const EXPERIMENT_FALLBACKS = [
  "prioritise_offer6_icp2",
  "benchmark_or_program_scoping",
] as const;
export type ExperimentFallback = (typeof EXPERIMENT_FALLBACKS)[number];

export interface DecisionInput {
  decision: ExperimentDecision;
  fallback?: ExperimentFallback | null;
  newEndsOn?: string | null;
}
export type DecideRefusal =
  | "human_required"
  | "decision_unknown"
  | "fallback_unknown"
  | "pass_bar_not_met"
  | "pass_bar_incomplete"
  | "end_date_required"
  | "end_date_not_allowed";
export type DecideResult = { ok: true } | { ok: false; code: DecideRefusal };

const refuse = (code: DecideRefusal): DecideResult => ({ ok: false, code });

export function canDecide(
  input: DecisionInput,
  evaluation: ExperimentEvaluation,
  actor: { type: "human" | "ai" | "system" },
): DecideResult {
  if (actor.type !== "human") return refuse("human_required");
  if (!(EXPERIMENT_DECISIONS as readonly string[]).includes(input.decision))
    return refuse("decision_unknown");
  if (
    input.fallback !== undefined &&
    input.fallback !== null &&
    !(EXPERIMENT_FALLBACKS as readonly string[]).includes(input.fallback)
  ) {
    return refuse("fallback_unknown");
  }
  if (input.decision === "extend") {
    if (!input.newEndsOn) return refuse("end_date_required");
  } else if (input.newEndsOn) {
    return refuse("end_date_not_allowed");
  }
  if (input.decision === "pass" && !evaluation.allMet) {
    return refuse(
      evaluation.anyNotMet || !evaluation.anyIncomplete
        ? "pass_bar_not_met"
        : "pass_bar_incomplete",
    );
  }
  return { ok: true };
}

export type ExperimentState = "draft" | "running" | "awaiting_decision" | "decided";

/** A running experiment past its end date reads as awaiting a decision; nothing else changes by itself. */
export function derivedExperimentState(
  stored: ExperimentState,
  endsOn: string | null,
  today: string,
): ExperimentState {
  return stored === "running" && endsOn !== null && today > endsOn ? "awaiting_decision" : stored;
}
