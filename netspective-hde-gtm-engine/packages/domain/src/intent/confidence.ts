import type { ConfidenceBand } from "./actions.js";
import type { IntentRules } from "./rules.js";
import { daysBetween, type IntentState } from "./state.js";

// The confidence band (spec FR-004, research R-03). Pure, versioned, never a model. Thresholds are
// hypotheses in `intent-rules-1`.
//   high   = buyer-confirmed pain, a strong or possible fit, no unresolved contradiction, fresh evidence
//   medium = a strong or possible fit with fresh evidence, and either a supported hypothesis with at least
//            one current approved signal and no contradiction, or buyer-confirmed pain with a contradiction
//   low    = everything else (unknown, weak, excluded or on-hold fit; stale-only evidence; engagement only)

export interface BandResult {
  band: ConfidenceBand;
  /** Short codes saying why, for the explanation. */
  reasons: string[];
}

export function confidenceBand(state: IntentState, rules: IntentRules): BandResult {
  const fit = state.icp.fit;
  const priorityFit = (fit === "strong" || fit === "possible") && !state.icp.onHold;
  const p = state.problem;
  const fresh =
    p.newestSupportAt !== null &&
    daysBetween(p.newestSupportAt, state.now) <= rules.confidence.freshnessDays;
  const contradiction = state.contradictions.length > 0;
  const pain = p.buyerConfirmed.length > 0;
  const supported = p.supportedHypotheses.length > 0 && p.currentApprovedSignals.length > 0;

  const reasons: string[] = [];
  if (!priorityFit) reasons.push(state.icp.onHold ? "fit_on_hold" : `fit_${fit}`);
  if (!fresh)
    reasons.push(p.newestSupportAt === null ? "no_supporting_evidence" : "evidence_stale");
  if (contradiction) reasons.push("contradiction");
  if (pain) reasons.push("buyer_confirmed_pain");
  if (supported) reasons.push("supported_hypothesis");

  if (priorityFit && fresh && pain && !contradiction) return { band: "high", reasons };
  if (priorityFit && fresh && ((supported && !contradiction) || (pain && contradiction))) {
    return { band: "medium", reasons };
  }
  return { band: "low", reasons };
}
