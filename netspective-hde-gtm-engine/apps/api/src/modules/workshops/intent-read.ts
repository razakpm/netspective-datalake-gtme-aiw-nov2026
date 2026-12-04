import type { Tx } from "@gtm/db";

// Read-only workshop facts for the intent module (feature 011). No permission check.

export function accountWorkshops(
  tx: Tx,
  accountId: string,
): { id: string; state: string; offerId: string; updatedAt: string }[] {
  return (
    tx
      .prepare(
        "SELECT id, state, offer_id, updated_at FROM workshop WHERE account_id = ? ORDER BY updated_at DESC, id",
      )
      .all(accountId) as { id: string; state: string; offer_id: string; updated_at: string }[]
  ).map((w) => ({ id: w.id, state: w.state, offerId: w.offer_id, updatedAt: w.updated_at }));
}
