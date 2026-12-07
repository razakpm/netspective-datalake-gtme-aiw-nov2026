import type { Tx } from "@gtm/db";

// Read-only AI and research cost for the analytics module (feature 012, research R-08). Every research model
// call is an `ai_invocation`, so this sum is the AI and research cost without double counting. No permission check.

export function aiCostByAccount(
  tx: Tx,
  fromAt: string,
  toAt: string,
): { accountId: string | null; costMicros: number; invocations: number }[] {
  return (
    tx
      .prepare(
        `SELECT account_id, COALESCE(SUM(cost_micros), 0) AS cost, COUNT(*) AS n FROM ai_invocation
         WHERE occurred_at >= ? AND occurred_at <= ? GROUP BY account_id ORDER BY account_id`,
      )
      .all(fromAt, toAt) as { account_id: string | null; cost: number; n: number }[]
  ).map((r) => ({ accountId: r.account_id, costMicros: r.cost, invocations: r.n }));
}
