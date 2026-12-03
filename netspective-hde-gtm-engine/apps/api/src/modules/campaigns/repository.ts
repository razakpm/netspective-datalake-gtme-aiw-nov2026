import type { Tx } from "@gtm/db";
import type { CampaignState } from "@gtm/domain";

// Persistence of the campaigns module (feature 009). SQL only.

export interface CampaignRow {
  id: string;
  name: string;
  icp_key: string;
  offer_id: string;
  asset_id: string;
  content_version_no: number;
  hypothesis_id: string | null;
  kind: "first_time" | "repeat";
  approval_reasons_json: string;
  state: CampaignState;
  lock_no: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}
export interface RecipientRow {
  id: string;
  campaign_id: string;
  account_id: string;
  contact_id: string;
  state: "included" | "excluded" | "skipped" | "sent" | "failed" | "unconfirmed";
  rationale_json: string;
  rationale_rule_version: string;
  eligibility_snapshot_json: string;
  eligibility_rule_version: string;
  exclusion_codes_json: string;
  uses_uncertain_hypothesis: number;
  removed_at: string | null;
  created_by: string;
  created_at: string;
}
export interface MessageRow {
  id: string;
  campaign_recipient_id: string;
  message_version: number;
  content_asset_id: string;
  content_version_no: number;
  sender_identity_id: string;
  subject: string;
  html: string;
  text: string;
  personal_json: string;
  headers_json: string;
  text_hash: string;
  findings_json: string;
  approval_reasons_json: string;
  author_id: string;
  state: string;
  skip_code: string | null;
  provider: string | null;
  provider_message_id: string | null;
  attempts: number;
  retry_after: string | null;
  queued_at: string | null;
  sent_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const getCampaign = (tx: Tx, id: string): CampaignRow | undefined =>
  tx.prepare("SELECT * FROM campaign WHERE id = ?").get(id) as CampaignRow | undefined;
export const getRecipient = (tx: Tx, id: string): RecipientRow | undefined =>
  tx.prepare("SELECT * FROM campaign_recipient WHERE id = ?").get(id) as RecipientRow | undefined;
export const recipientsOf = (tx: Tx, campaignId: string): RecipientRow[] =>
  tx
    .prepare(
      "SELECT * FROM campaign_recipient WHERE campaign_id = ? AND removed_at IS NULL ORDER BY created_at, rowid",
    )
    .all(campaignId) as unknown as RecipientRow[];
export const getMessage = (tx: Tx, id: string): MessageRow | undefined =>
  tx.prepare("SELECT * FROM message WHERE id = ?").get(id) as MessageRow | undefined;
/** The current (latest, not superseded) message of a recipient. */
export const currentMessage = (tx: Tx, recipientId: string): MessageRow | undefined =>
  tx
    .prepare(
      "SELECT * FROM message WHERE campaign_recipient_id = ? ORDER BY message_version DESC LIMIT 1",
    )
    .get(recipientId) as MessageRow | undefined;
export const messagesOfCampaign = (tx: Tx, campaignId: string): MessageRow[] =>
  tx
    .prepare(
      `SELECT m.* FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       WHERE r.campaign_id = ? AND r.removed_at IS NULL
         AND m.message_version = (SELECT MAX(message_version) FROM message WHERE campaign_recipient_id = m.campaign_recipient_id)
       ORDER BY r.created_at, r.rowid`,
    )
    .all(campaignId) as unknown as MessageRow[];

export function moveCampaign(
  tx: Tx,
  c: CampaignRow,
  to: CampaignState,
  by: string,
  at: string,
  reason: string | null = null,
): void {
  tx.prepare(
    "UPDATE campaign SET state = ?, lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
  ).run(to, at, c.id);
  tx.prepare(
    `INSERT INTO campaign_history (id, campaign_id, from_state, to_state, reason, changed_by, changed_at)
     VALUES (lower(hex(randomblob(16))),?,?,?,?,?,?)`,
  ).run(c.id, c.state, to, reason, by, at);
}

/** The approve links over a message: the hashes an approval covered. */
export const approvedHashes = (tx: Tx, messageId: string): string[] =>
  (
    tx
      .prepare(
        `SELECT l.text_hash FROM message_approval_message l JOIN message_approval a ON a.id = l.approval_id
         WHERE l.message_id = ? AND a.decision = 'approve'`,
      )
      .all(messageId) as { text_hash: string }[]
  ).map((r) => r.text_hash);
