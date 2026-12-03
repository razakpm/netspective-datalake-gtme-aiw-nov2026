import type { Tx } from "@gtm/db";
import { isCurrentEvidence } from "@gtm/domain";

// Read-only signal facts by id for feature 009 (research R-01): whether each is approved and current now,
// its type, account and date. No permission check and no change. Unknown ids are left out.

export interface SignalForContent {
  id: string;
  accountId: string;
  typeKey: string;
  observedAt: string;
  /** The public observation text (no excerpt). */
  observation: string;
  approved: boolean;
  current: boolean;
}

export function signalsByIds(tx: Tx, ids: readonly string[], now: Date): SignalForContent[] {
  if (ids.length === 0) return [];
  const rows = tx
    .prepare(
      `SELECT id, account_id, type_key, observed_at, observation, review_status, fresh_until, purged_at, retain_until
       FROM signal WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY id`,
    )
    .all(...ids) as {
    id: string;
    account_id: string;
    type_key: string;
    observed_at: string;
    observation: string;
    review_status: "pending" | "approved" | "rejected" | "contradictory";
    fresh_until: string;
    purged_at: string | null;
    retain_until: string;
  }[];
  return rows.map((s) => {
    const purged = s.purged_at !== null || s.retain_until <= now.toISOString();
    return {
      id: s.id,
      accountId: s.account_id,
      typeKey: s.type_key,
      observedAt: s.observed_at,
      observation: s.observation,
      approved: s.review_status === "approved",
      current: isCurrentEvidence(
        { reviewStatus: s.review_status, freshUntil: s.fresh_until, purged },
        now,
      ),
    };
  });
}
