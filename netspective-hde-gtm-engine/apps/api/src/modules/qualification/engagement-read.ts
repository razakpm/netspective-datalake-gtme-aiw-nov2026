import type { Tx } from "@gtm/db";

// Read-only qualification facts for the engagement history (feature 010), wired into engagement's ports at
// composition (qualification imports engagement, so the reverse import would be a cycle). No permission check.
export function qualificationFacts(
  tx: Tx,
  qualificationId: string,
): { accountId: string; offerId: string } | null {
  const r = tx
    .prepare("SELECT account_id, offer_id FROM qualification WHERE id = ?")
    .get(qualificationId) as { account_id: string; offer_id: string } | undefined;
  return r ? { accountId: r.account_id, offerId: r.offer_id } : null;
}
