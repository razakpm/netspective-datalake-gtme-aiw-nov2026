import type { NbaAction } from "./actions.js";
import type { IntentRules } from "./rules.js";
import type { IntentState } from "./state.js";

// The fixed fallback choice (spec FR-014, research R-06): the first allowed action in `fallbackOrder`.
// When the ICP fit is unknown, verifying it comes before researching the account. Pure.

export function fallbackChoice(
  allowed: readonly NbaAction[],
  state: IntentState,
  rules: IntentRules,
): NbaAction {
  let order = [...rules.fallbackOrder];
  if (state.icp.fit === "unknown") {
    order = order.filter((a) => a !== "verify_icp");
    order.splice(order.indexOf("research_account"), 0, "verify_icp");
  }
  return order.find((a) => allowed.includes(a)) ?? "do_nothing";
}

/** Up to two further allowed actions, in fallback order, as alternatives. */
export function fallbackAlternatives(
  chosen: NbaAction,
  allowed: readonly NbaAction[],
  rules: IntentRules,
): NbaAction[] {
  return rules.fallbackOrder.filter((a) => a !== chosen && allowed.includes(a)).slice(0, 2);
}
