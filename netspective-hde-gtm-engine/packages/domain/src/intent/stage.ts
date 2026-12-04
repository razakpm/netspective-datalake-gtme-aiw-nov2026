import type { BuyingStage } from "./actions.js";
import type { IntentRules } from "./rules.js";
import type { IntentState } from "./state.js";

// The buying stage (spec FR-005, research R-04). Pure; the first stage in `stageOrder` whose condition
// holds wins. Engagement alone (downloads, opens, clicks) never reaches problem_confirmed (FR-003).

const conditions: Record<BuyingStage, (s: IntentState) => boolean> = {
  not_a_target: (s) => s.icp.fit === "excluded" || s.icp.onHold,
  deferred: (s) =>
    s.qualification.latestOutcome === "defer" || s.qualification.latestOutcome === "not_qualified",
  scoping: (s) => s.qualification.sqlMet || s.qualification.scopeRequested,
  qualifying: (s) => s.qualification.open,
  engaged: (s) =>
    s.workshops.held > 0 || s.workshops.booked > 0 || s.engagement.interestedReplyAt !== null,
  problem_confirmed: (s) => s.problem.buyerConfirmed.length > 0,
  problem_suspected: (s) => s.problem.supportedHypotheses.length > 0,
  no_signal: () => true,
};

export function buyingStage(state: IntentState, rules: IntentRules): BuyingStage {
  for (const stage of rules.stageOrder) if (conditions[stage](state)) return stage;
  return "no_signal";
}
