import type { Tx } from "@gtm/db";

// Read-only campaign facts (`offerKey` is the offer's stable id, `offer-1`) for the pipeline and analytics modules (feature 012, research R-08). No permission check.

/** The offer, account and contact a sent message's campaign targets. */
export function campaignOfMessage(
  tx: Tx,
  messageId: string,
): {
  campaignId: string;
  offerId: string;
  offerKey: string;
  accountId: string;
  contactId: string;
} | null {
  const r = tx
    .prepare(
      `SELECT c.id AS campaign_id, c.offer_id, c.offer_id AS offer_key, cr.account_id, cr.contact_id
       FROM message m
       JOIN campaign_recipient cr ON cr.id = m.campaign_recipient_id
       JOIN campaign c ON c.id = cr.campaign_id
       WHERE m.id = ?`,
    )
    .get(messageId) as
    | {
        campaign_id: string;
        offer_id: string;
        offer_key: string;
        account_id: string;
        contact_id: string;
      }
    | undefined;
  return r
    ? {
        campaignId: r.campaign_id,
        offerId: r.offer_id,
        offerKey: r.offer_key,
        accountId: r.account_id,
        contactId: r.contact_id,
      }
    : null;
}

/** Messages sent in a window to given contacts, for the Offer 1 contact-attempt count. */
export function messagesSentTo(
  tx: Tx,
  contactIds: readonly string[],
  fromAt: string,
  toAt: string,
): { messageId: string; contactId: string; accountId: string; sentAt: string }[] {
  if (contactIds.length === 0) return [];
  return (
    tx
      .prepare(
        `SELECT m.id, cr.contact_id, cr.account_id, m.sent_at FROM message m
         JOIN campaign_recipient cr ON cr.id = m.campaign_recipient_id
         WHERE m.state = 'sent' AND m.sent_at >= ? AND m.sent_at <= ?
           AND cr.contact_id IN (${contactIds.map(() => "?").join(",")}) ORDER BY m.sent_at, m.id`,
      )
      .all(fromAt, toAt, ...contactIds) as {
      id: string;
      contact_id: string;
      account_id: string;
      sent_at: string;
    }[]
  ).map((m) => ({
    messageId: m.id,
    contactId: m.contact_id,
    accountId: m.account_id,
    sentAt: m.sent_at,
  }));
}
