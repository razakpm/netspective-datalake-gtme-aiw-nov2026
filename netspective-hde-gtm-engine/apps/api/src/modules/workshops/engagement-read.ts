import type { Tx } from "@gtm/db";

// Read-only workshop facts for the engagement history (feature 010). Engagement cannot import workshops (this
// module imports engagement), so these are wired into engagement's ports at composition. No permission check.

export function workshopFacts(
  tx: Tx,
  workshopId: string,
): { accountId: string; contactId: string; offerId: string } | null {
  const r = tx
    .prepare("SELECT account_id, contact_id, offer_id FROM workshop WHERE id = ?")
    .get(workshopId) as { account_id: string; contact_id: string; offer_id: string } | undefined;
  return r ? { accountId: r.account_id, contactId: r.contact_id, offerId: r.offer_id } : null;
}

/** Workshops moved to `no_show` after a time, with the time of the move (no event is emitted for it). */
export function noShowsSince(tx: Tx, since: string): { workshopId: string; at: string }[] {
  return (
    tx
      .prepare(
        "SELECT workshop_id, changed_at FROM workshop_state_history WHERE to_state = 'no_show' AND changed_at > ? ORDER BY changed_at, rowid",
      )
      .all(since) as { workshop_id: string; changed_at: string }[]
  ).map((r) => ({ workshopId: r.workshop_id, at: r.changed_at }));
}
