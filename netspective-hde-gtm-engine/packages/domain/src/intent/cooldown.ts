import type { NbaAction } from "./actions.js";
import type { IntentRules } from "./rules.js";
import { daysBetween, type IntentState } from "./state.js";

// The reject cooldown (spec FR-026a): after a person rejects an action, it is not proposed again for the
// account until a relevant input changes (a different inputs hash) or the cooldown passes. Pure.

export type Rejection = IntentState["rejections"][number];

export function isCoolingDown(
  rejection: Rejection,
  now: string,
  inputsHash: string,
  rules: IntentRules,
): boolean {
  return (
    rejection.inputsHash === inputsHash &&
    daysBetween(rejection.rejectedAt, now) < rules.rejectCooldownDays
  );
}

/** The latest rejection of `action` still cooling down, or null. */
export function activeRejection(
  action: NbaAction,
  state: IntentState,
  rules: IntentRules,
): Rejection | null {
  const candidates = state.rejections
    .filter((r) => r.action === action && isCoolingDown(r, state.now, state.inputsHash, rules))
    .sort((a, b) => (a.rejectedAt < b.rejectedAt ? 1 : -1));
  return candidates[0] ?? null;
}

/** The latest rejection of `action` at all (shown when it is proposed again). */
export function lastRejection(action: NbaAction, state: IntentState): Rejection | null {
  const all = state.rejections
    .filter((r) => r.action === action)
    .sort((a, b) => (a.rejectedAt < b.rejectedAt ? 1 : -1));
  return all[0] ?? null;
}
