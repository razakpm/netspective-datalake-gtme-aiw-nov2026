import type { Tx } from "@gtm/db";

// Read-only signal facts for the pipeline and analytics modules (feature 012, research R-05, R-11). No
// permission check.

/** Approved signals of an account recorded before a time (for "signals before a held session"). */
export function approvedSignalsBefore(
  tx: Tx,
  accountId: string,
  beforeAt: string,
): { id: string; typeKey: string; collectedAt: string }[] {
  return (
    tx
      .prepare(
        `SELECT id, type_key, collected_at FROM signal
         WHERE account_id = ? AND review_status = 'approved' AND collected_at < ? ORDER BY collected_at, id`,
      )
      .all(accountId, beforeAt) as { id: string; type_key: string; collected_at: string }[]
  ).map((s) => ({ id: s.id, typeKey: s.type_key, collectedAt: s.collected_at }));
}

/** Whether a signal is buyer-confirmed (a confirmed buyer statement). Null when the signal does not exist. */
export function isBuyerConfirmedSignal(tx: Tx, signalId: string): boolean | null {
  const r = tx.prepare("SELECT evidence_status FROM signal WHERE id = ?").get(signalId) as
    { evidence_status: string } | undefined;
  return r ? r.evidence_status === "buyer_confirmed" : null;
}
