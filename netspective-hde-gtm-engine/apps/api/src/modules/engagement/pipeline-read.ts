import type { Tx } from "@gtm/db";

// Read-only reply timing for the analytics module (feature 012, research R-09): the time an inbound reply was
// received and the time of the first human response sent for it. No permission check.

export function replyResponseTimes(
  tx: Tx,
  fromAt: string,
  toAt: string,
): { replyId: string; accountId: string | null; receivedAt: string; respondedAt: string | null }[] {
  return (
    tx
      .prepare(
        `SELECT r.id, r.account_id, r.received_at,
           (SELECT MIN(s.finished_at) FROM reply_send s JOIN reply_draft d ON d.id = s.draft_id
            WHERE d.reply_id = r.id AND s.outcome = 'sent') AS responded_at
         FROM inbound_reply r WHERE r.received_at >= ? AND r.received_at <= ? ORDER BY r.received_at, r.id`,
      )
      .all(fromAt, toAt) as {
      id: string;
      account_id: string | null;
      received_at: string;
      responded_at: string | null;
    }[]
  ).map((r) => ({
    replyId: r.id,
    accountId: r.account_id,
    receivedAt: r.received_at,
    respondedAt: r.responded_at,
  }));
}

/** Whether a reply extract was confirmed by a person and its signal is a buyer-confirmed statement. Null when unknown. */
export function isConfirmedReplyExtract(tx: Tx, extractId: string): boolean | null {
  const r = tx
    .prepare(
      `SELECT e.status, s.evidence_status FROM reply_extract e
       LEFT JOIN signal s ON s.id = e.signal_id WHERE e.id = ?`,
    )
    .get(extractId) as { status: string; evidence_status: string | null } | undefined;
  if (!r) return null;
  return r.status === "confirmed" && r.evidence_status === "buyer_confirmed";
}

/** The account and offer of an offer request (a download, a working session or an intake), for the watcher. */
export function offerRequestSource(
  tx: Tx,
  requestId: string,
): { accountId: string | null; offerId: string; kind: string } | null {
  const r = tx
    .prepare("SELECT account_id, offer_id, kind FROM offer_request WHERE id = ?")
    .get(requestId) as { account_id: string | null; offer_id: string; kind: string } | undefined;
  return r ? { accountId: r.account_id, offerId: r.offer_id, kind: r.kind } : null;
}
