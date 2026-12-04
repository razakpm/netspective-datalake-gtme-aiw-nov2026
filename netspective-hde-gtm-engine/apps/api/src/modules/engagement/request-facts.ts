import type { Tx } from "@gtm/db";

// The account, contact and kind of a form request (feature 006), for the engagement history (feature 010).
export function requestFacts(
  tx: Tx,
  requestId: string,
): { accountId: string | null; contactId: string | null; kind: string; receivedAt: string } | null {
  const r = tx
    .prepare(
      "SELECT account_id, contact_id, kind, submitted_at AS created_at FROM offer_request WHERE id = ?",
    )
    .get(requestId) as
    | { account_id: string | null; contact_id: string | null; kind: string; created_at: string }
    | undefined;
  return r
    ? { accountId: r.account_id, contactId: r.contact_id, kind: r.kind, receivedAt: r.created_at }
    : null;
}
