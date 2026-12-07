import type { CriteriaCounts } from "./count.js";
import type { CriterionState, PassBar, PassBarCriterion } from "./design.js";

// The pure pass-bar evaluation (FR-014, research R-07): each criterion is met, not met or incomplete, with the
// records counted and the records that are missing. A criterion is incomplete whenever records needed to count it
// are missing, whatever the count, so that "pass" is never called on partial information.

export interface CriterionResult {
  key: PassBarCriterion;
  threshold: number;
  status: "hypothesis" | "measured" | "replaced";
  count: number;
  state: CriterionState;
  recordIds: string[];
  missingIds: string[];
}
export interface ExperimentEvaluation {
  criteria: CriterionResult[];
  allMet: boolean;
  anyNotMet: boolean;
  anyIncomplete: boolean;
}

export function evaluatePassBar(counts: CriteriaCounts, passBar: PassBar): ExperimentEvaluation {
  const read = (key: PassBarCriterion): { count: number; ids: string[]; missing: string[] } => {
    switch (key) {
      case "sessions_held":
        return { ...counts.sessionsHeld, missing: [] };
      case "delay_and_owner":
        return { ...counts.delayAndOwner, missing: counts.delayAndOwner.incompleteIds };
      case "agree_to_scoping":
        return { ...counts.agreeToScoping, missing: [] };
      case "funding_path":
        return { ...counts.fundingPath, missing: counts.fundingPath.incompleteIds };
    }
  };
  const criteria: CriterionResult[] = passBar.criteria.map((c) => {
    const r = read(c.key);
    const state: CriterionState =
      r.missing.length > 0 ? "incomplete" : r.count >= c.threshold ? "met" : "not_met";
    return {
      key: c.key,
      threshold: c.threshold,
      status: c.status,
      count: r.count,
      state,
      recordIds: r.ids,
      missingIds: r.missing,
    };
  });
  return {
    criteria,
    allMet: criteria.every((c) => c.state === "met"),
    anyNotMet: criteria.some((c) => c.state === "not_met"),
    anyIncomplete: criteria.some((c) => c.state === "incomplete"),
  };
}
