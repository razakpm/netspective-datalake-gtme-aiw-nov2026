import type { NbaAction, Urgency } from "./actions.js";
import type { IntentRules } from "./rules.js";
import { DAY_MS, daysBetween, type IntentState } from "./state.js";

// Urgency and the review date (spec FR-019, research R-07). Pure; days are hypotheses.

const within = (at: string | null, now: string, days: number) =>
  at !== null && daysBetween(at, now) <= days;

export function urgencyOf(action: NbaAction, state: IntentState, rules: IntentRules): Urgency {
  const u = rules.urgency;
  if (action === "do_nothing") return "low";
  const recentEngagement = within(
    state.engagement.lastEngagementAt,
    state.now,
    u.recentEngagementDays,
  );
  if (action === "research_account" && !recentEngagement) return "low";
  if (
    state.qualification.sqlMet ||
    within(state.problem.buyerConfirmedNewestAt, state.now, u.buyerPainDays) ||
    within(state.engagement.interestedReplyAt, state.now, u.interestedReplyDays)
  ) {
    return "high";
  }
  return "normal";
}

/** The review (expiry) date: now plus the urgency's review days. */
export function reviewAt(urgency: Urgency, now: string, rules: IntentRules): string {
  return new Date(Date.parse(now) + rules.reviewDays[urgency] * DAY_MS).toISOString();
}
