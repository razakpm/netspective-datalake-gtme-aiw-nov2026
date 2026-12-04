import type { Tx } from "@gtm/db";

// Read-only qualification facts for the intent module (feature 011, research R-01). The account's latest
// qualification: whether it is open, the latest SQL evaluation, the latest outcome, an open scope request, and
// each fact's status. No permission check.

export interface IntentQualificationFacts {
  id: string;
  offerId: string;
  open: boolean;
  sqlMet: boolean;
  evaluationId: string | null;
  latestOutcome: "qualified" | "not_qualified" | "defer" | null;
  outcomeAt: string | null;
  scopeRequested: boolean;
  facts: { id: string; dimension: string; status: string; updatedAt: string }[];
}

export function accountQualification(tx: Tx, accountId: string): IntentQualificationFacts | null {
  const q = tx
    .prepare(
      "SELECT id, offer_id FROM qualification WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .get(accountId) as { id: string; offer_id: string } | undefined;
  if (!q) return null;
  const ev = tx
    .prepare(
      "SELECT id, sql_met FROM qualification_evaluation WHERE qualification_id = ? ORDER BY evaluated_at DESC, rowid DESC LIMIT 1",
    )
    .get(q.id) as { id: string; sql_met: number } | undefined;
  const out = tx
    .prepare(
      "SELECT outcome, recorded_at FROM qualification_outcome WHERE qualification_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1",
    )
    .get(q.id) as
    { outcome: IntentQualificationFacts["latestOutcome"]; recorded_at: string } | undefined;
  const scope = tx
    .prepare(
      "SELECT count(*) n FROM scope_request WHERE qualification_id = ? AND state = 'requested'",
    )
    .get(q.id) as { n: number };
  const facts = (
    tx
      .prepare(
        "SELECT id, dimension, status, updated_at FROM qualification_fact WHERE qualification_id = ? ORDER BY dimension",
      )
      .all(q.id) as { id: string; dimension: string; status: string; updated_at: string }[]
  ).map((f) => ({ id: f.id, dimension: f.dimension, status: f.status, updatedAt: f.updated_at }));
  return {
    id: q.id,
    offerId: q.offer_id,
    open: !out,
    sqlMet: ev?.sql_met === 1,
    evaluationId: ev?.id ?? null,
    latestOutcome: out?.outcome ?? null,
    outcomeAt: out?.recorded_at ?? null,
    scopeRequested: scope.n > 0,
    facts,
  };
}

/** The account of a scope request (for the watcher). */
export function accountOfScopeRequest(tx: Tx, scopeRequestId: string): string | null {
  const r = tx.prepare("SELECT account_id FROM scope_request WHERE id = ?").get(scopeRequestId) as
    { account_id: string } | undefined;
  return r?.account_id ?? null;
}
