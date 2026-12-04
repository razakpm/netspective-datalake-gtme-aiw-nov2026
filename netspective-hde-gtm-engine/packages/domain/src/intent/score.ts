import type { BuyingStage, ConfidenceBand, Urgency } from "./actions.js";
import type { FitStatus } from "../icp/types.js";
import type { IntentRules } from "./rules.js";

// The secondary score (spec FR-006, research R-07): 0 to 100, for sorting and filtering only. Nothing in
// allowedActions, the fallback or the verifier reads it. A labelled hypothesis with its version.

export function secondaryScore(
  input: { band: ConfidenceBand; stage: BuyingStage; urgency: Urgency; fit: FitStatus },
  rules: IntentRules,
): number {
  if (input.stage === "not_a_target") return 0;
  const s = rules.score as Record<"band" | "stage" | "urgency" | "fit", Record<string, number>>;
  const pick = (table: Record<string, number>, key: string) => table[key] ?? 0;
  const total =
    pick(s.band, input.band) +
    pick(s.stage, input.stage) +
    pick(s.urgency, input.urgency) +
    pick(s.fit, input.fit);
  return Math.max(0, Math.min(100, total));
}
