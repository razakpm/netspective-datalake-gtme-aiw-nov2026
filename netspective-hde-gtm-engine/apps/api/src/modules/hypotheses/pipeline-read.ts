import type { Tx } from "@gtm/db";

// Read-only hypothesis facts for the pipeline module (feature 012, research R-06). No permission check.
// Outcomes reference hypotheses but never change one (FR-019): this file only reads.

export function hypothesisSource(
  tx: Tx,
  id: string,
): { id: string; accountId: string; status: string } | null {
  const r = tx
    .prepare("SELECT id, account_id, status FROM account_hypothesis WHERE id = ?")
    .get(id) as { id: string; account_id: string; status: string } | undefined;
  return r ? { id: r.id, accountId: r.account_id, status: r.status } : null;
}

export const hypothesisExists = (tx: Tx, id: string): boolean => hypothesisSource(tx, id) !== null;

/** Hypotheses of an account that moved to a status (validated, rejected...) in a window, for the verdict report. */
export function statusDecisionsInWindow(
  tx: Tx,
  fromAt: string,
  toAt: string,
): { hypothesisId: string; accountId: string; toStatus: string; decidedAt: string }[] {
  return (
    tx
      .prepare(
        `SELECT d.hypothesis_id, h.account_id, d.to_status, d.decided_at
         FROM hypothesis_status_decision d JOIN account_hypothesis h ON h.id = d.hypothesis_id
         WHERE d.decided_at >= ? AND d.decided_at <= ? ORDER BY d.decided_at, d.id`,
      )
      .all(fromAt, toAt) as {
      hypothesis_id: string;
      account_id: string;
      to_status: string;
      decided_at: string;
    }[]
  ).map((d) => ({
    hypothesisId: d.hypothesis_id,
    accountId: d.account_id,
    toStatus: d.to_status,
    decidedAt: d.decided_at,
  }));
}
