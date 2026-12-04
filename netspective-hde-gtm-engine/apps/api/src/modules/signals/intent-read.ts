import type { Tx } from "@gtm/db";

// Read-only signal facts for the intent module (feature 011, research R-01, R-02). Identifiers, codes, dates and
// the approved observation text (for the assistant's evidence block). No permission check.

export interface IntentSignalFact {
  id: string;
  contactId: string | null;
  typeKey: string;
  evidenceStatus: string;
  reviewStatus: string;
  freshnessState: string;
  observedAt: string;
  observation: string;
}

/** The account's signals that are not purged, newest first. */
export function accountSignalFacts(tx: Tx, accountId: string): IntentSignalFact[] {
  return (
    tx
      .prepare(
        `SELECT id, contact_id, type_key, evidence_status, review_status, freshness_state, observed_at, observation
         FROM signal WHERE account_id = ? AND purged_at IS NULL ORDER BY observed_at DESC, id`,
      )
      .all(accountId) as Record<string, string | null>[]
  ).map((r) => ({
    id: r["id"]!,
    contactId: r["contact_id"] ?? null,
    typeKey: r["type_key"]!,
    evidenceStatus: r["evidence_status"]!,
    reviewStatus: r["review_status"]!,
    freshnessState: r["freshness_state"]!,
    observedAt: r["observed_at"]!,
    observation: r["observation"]!,
  }));
}

/** Unresolved contradictions that involve one of the account's signals. */
export function openContradictions(
  tx: Tx,
  accountId: string,
): { id: string; signalIds: string[] }[] {
  return (
    tx
      .prepare(
        `SELECT c.id, c.signal_a, c.signal_b FROM signal_contradiction c
         WHERE c.resolved_at IS NULL AND (
           c.signal_a IN (SELECT id FROM signal WHERE account_id = ?) OR
           c.signal_b IN (SELECT id FROM signal WHERE account_id = ?))
         ORDER BY c.created_at, c.id`,
      )
      .all(accountId, accountId) as { id: string; signal_a: string; signal_b: string }[]
  ).map((r) => ({ id: r.id, signalIds: [r.signal_a, r.signal_b] }));
}

/** The account a signal belongs to. */
export function accountOfSignal(tx: Tx, signalId: string): string | null {
  const r = tx.prepare("SELECT account_id FROM signal WHERE id = ?").get(signalId) as
    { account_id: string } | undefined;
  return r?.account_id ?? null;
}
