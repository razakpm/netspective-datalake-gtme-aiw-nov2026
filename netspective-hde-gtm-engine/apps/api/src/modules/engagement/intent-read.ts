import type { Tx } from "@gtm/db";

// Read-only engagement facts for the intent module (feature 011, research R-01). Identifiers, kinds, categories
// and times only: no reply text, subject or address. No permission check.

export interface IntentEngagementFacts {
  events: { id: string; kind: string; category: string; occurredAt: string }[];
  /** When the latest reply classified interested or question arrived. */
  interestedReplyAt: string | null;
  /** Contacts with a reply opt-out request awaiting review. */
  pendingOptOutContactIds: string[];
}

export function accountEngagementFacts(tx: Tx, accountId: string): IntentEngagementFacts {
  const events = (
    tx
      .prepare(
        `SELECT id, kind, category, occurred_at FROM engagement_event WHERE account_id = ?
         ORDER BY occurred_at DESC, id DESC LIMIT 50`,
      )
      .all(accountId) as { id: string; kind: string; category: string; occurred_at: string }[]
  ).map((e) => ({ id: e.id, kind: e.kind, category: e.category, occurredAt: e.occurred_at }));
  const interested = tx
    .prepare(
      `SELECT max(r.received_at) at FROM inbound_reply r
       WHERE r.account_id = ? AND (
         SELECT a.category FROM reply_analysis a WHERE a.reply_id = r.id ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1
       ) IN ('interested','question')`,
    )
    .get(accountId) as { at: string | null };
  const pending = (
    tx
      .prepare(
        `SELECT DISTINCT r.contact_id FROM optout_review o JOIN inbound_reply r ON r.id = o.reply_id
         WHERE o.status = 'pending' AND r.account_id = ? AND r.contact_id IS NOT NULL ORDER BY r.contact_id`,
      )
      .all(accountId) as { contact_id: string }[]
  ).map((r) => r.contact_id);
  return { events, interestedReplyAt: interested.at, pendingOptOutContactIds: pending };
}

/** The account a reply is matched to (for the watcher). */
export function accountOfReply(tx: Tx, replyId: string): string | null {
  const r = tx.prepare("SELECT account_id FROM inbound_reply WHERE id = ?").get(replyId) as
    { account_id: string | null } | undefined;
  return r?.account_id ?? null;
}
