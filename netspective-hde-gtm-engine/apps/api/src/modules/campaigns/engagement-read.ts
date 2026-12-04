import type { Tx } from "@gtm/db";
import { issueToken, type EligibilityReason, type SenderIdentityFacts } from "@gtm/domain";
import type { ConsentReader } from "../offers/index.js";
import { eligibilityFor } from "./eligibility.js";
import { activeIdentity, approvedPolicy, identityFacts, maxLinksOf } from "./settings.js";

// Read-only views of sent messages for feature 010 (engagement and replies). No permission check and no change;
// identifiers only, never a body or an address.

export interface SentMessageRef {
  messageId: string;
  recipientId: string;
  campaignId: string;
  accountId: string;
  contactId: string;
  subject: string;
  threadRef: string | null;
  sentAt: string | null;
  identityId: string;
}

const SELECT = `SELECT m.id AS message_id, r.id AS recipient_id, r.campaign_id, r.account_id, r.contact_id,
  m.subject, m.thread_ref, m.sent_at, m.sender_identity_id
  FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id`;
type Row = {
  message_id: string;
  recipient_id: string;
  campaign_id: string;
  account_id: string;
  contact_id: string;
  subject: string;
  thread_ref: string | null;
  sent_at: string | null;
  sender_identity_id: string;
};
const view = (r: Row | undefined): SentMessageRef | null =>
  r
    ? {
        messageId: r.message_id,
        recipientId: r.recipient_id,
        campaignId: r.campaign_id,
        accountId: r.account_id,
        contactId: r.contact_id,
        subject: r.subject,
        threadRef: r.thread_ref,
        sentAt: r.sent_at,
        identityId: r.sender_identity_id,
      }
    : null;

export const messageByProviderId = (tx: Tx, provider: string, providerMessageId: string) =>
  view(
    tx
      .prepare(`${SELECT} WHERE m.provider = ? AND m.provider_message_id = ?`)
      .get(provider, providerMessageId) as Row | undefined,
  );

export const messageByThreadRef = (tx: Tx, ref: string) =>
  view(tx.prepare(`${SELECT} WHERE m.thread_ref = ?`).get(ref) as Row | undefined);

export const recipientOfMessage = (tx: Tx, messageId: string) =>
  view(tx.prepare(`${SELECT} WHERE m.id = ?`).get(messageId) as Row | undefined);

/** The latest message sent to an email hash since a time (matching a reply by address). */
export const latestMessageToHash = (tx: Tx, emailHash: string, since: string) =>
  view(
    tx
      .prepare(
        `${SELECT} JOIN contact c ON c.id = r.contact_id
         WHERE c.email_hash = ? AND m.state = 'sent' AND m.sent_at >= ? ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1`,
      )
      .get(emailHash, since) as Row | undefined,
  );

/** The visible and one-click unsubscribe URLs of a recipient (the same token every message version uses). */
export function unsubscribeUrlsFor(
  recipientId: string,
  settings: { unsubscribeKey: string; publicBaseUrl: string },
) {
  const token = issueToken(recipientId, settings.unsubscribeKey);
  const base = settings.publicBaseUrl.replace(/\/$/, "");
  return {
    visible: `${base}/public/unsubscribe/${token}`,
    oneClick: `${base}/api/v1/public/unsubscribe/${token}`,
  };
}

/**
 * Why a contact cannot be answered (feature 010, research R-12): feature 009's eligibility, keeping only the
 * reasons that apply to answering someone who wrote to us (ICP fit, personal address and jurisdiction do not).
 */
const REPLY_BLOCKING: ReadonlySet<EligibilityReason> = new Set([
  "account_suppressed",
  "contact_suppressed",
  "unsubscribed",
  "permission_refused",
  "contact_erased",
  "hard_bounce",
  "complaint",
]);
export function replyContactability(
  tx: Tx,
  consent: ConsentReader,
  who: { accountId: string; contactId: string },
): EligibilityReason[] {
  return eligibilityFor(tx, consent, { ...who, icpKey: "" }).reasons.filter((r) =>
    REPLY_BLOCKING.has(r),
  );
}

/** The verified sender identity and the approved policy's link limit, for rendering a reply. */
export function replySender(
  tx: Tx,
): { id: string; verified: boolean; facts: SenderIdentityFacts; maxLinks: number } | null {
  const identity = activeIdentity(tx);
  if (!identity) return null;
  return {
    id: identity.id,
    verified: identity.verified,
    facts: identityFacts(identity),
    maxLinks: maxLinksOf(approvedPolicy(tx)),
  };
}

/** The business email of a message's recipient (to answer their reply). */
export function recipientAddress(tx: Tx, messageId: string): string | null {
  const r = tx
    .prepare(
      `SELECT c.business_email FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       JOIN contact c ON c.id = r.contact_id WHERE m.id = ?`,
    )
    .get(messageId) as { business_email: string | null } | undefined;
  return r?.business_email ?? null;
}
