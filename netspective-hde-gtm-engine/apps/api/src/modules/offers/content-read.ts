import type { Tx } from "@gtm/db";
import { CapacityService, type CapacityStatus } from "./capacity.js";

// Read-only offer facts for feature 009 (research R-01): an offer's capacity and the latest routing result
// for an account and contact, used for "why this offer" in a recipient's rationale. No permission check.

/** The capacity of an offer for the period containing `at`, in the business time zone. */
export const capacityOf = (
  tx: Tx,
  offerId: string,
  at: Date,
  businessTimeZone: string,
): CapacityStatus =>
  new CapacityService(null as never, { businessTimeZone }).statusIn(tx, offerId, at);

export interface LatestRecommendation {
  id: string;
  outcome: "offer" | "research" | "no_action";
  offerId: string | null;
  outreach: "allowed" | "blocked";
  blockedReasons: string[];
  reviewState: "pending" | "accepted" | "dismissed";
  ruleSetVersion: number;
  createdAt: string;
}

/** The newest recommendation for the contact at the account (or for the account when no contact is given). */
export function latestRecommendation(
  tx: Tx,
  accountId: string,
  contactId: string | null,
): LatestRecommendation | null {
  const row = tx
    .prepare(
      `SELECT id, outcome, offer_id, outreach, blocked_reasons_json, review_state, rule_set_version, created_at
       FROM offer_recommendation WHERE account_id = ? AND contact_id IS ?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(accountId, contactId) as
    | {
        id: string;
        outcome: LatestRecommendation["outcome"];
        offer_id: string | null;
        outreach: LatestRecommendation["outreach"];
        blocked_reasons_json: string;
        review_state: LatestRecommendation["reviewState"];
        rule_set_version: number;
        created_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    outcome: row.outcome,
    offerId: row.offer_id,
    outreach: row.outreach,
    blockedReasons: JSON.parse(row.blocked_reasons_json) as string[],
    reviewState: row.review_state,
    ruleSetVersion: row.rule_set_version,
    createdAt: row.created_at,
  };
}
