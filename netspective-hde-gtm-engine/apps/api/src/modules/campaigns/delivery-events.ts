import type { Tx } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import { applyOptOut, contactById } from "../contacts/index.js";
import { getRecipient } from "./repository.js";

// Delivery events (feature 009, research R-16). Feature 010 receives and verifies provider webhooks and
// calls `record`; tests here call it directly. A repeated provider event id is ignored. A hard bounce or a
// complaint suppresses the address at once, in the same transaction; a soft bounce suppresses nothing.

export interface DeliveryEventInput {
  provider: "fake" | "mailpit" | "ses";
  providerEventId: string;
  providerMessageId: string;
  kind: "delivered" | "deferred" | "bounced_hard" | "bounced_soft" | "complained" | "rejected";
  code?: string | null;
  occurredAt: string;
}

export const DeliveryEvents = {
  record(tx: Tx, e: DeliveryEventInput, now: () => Date): { recorded: boolean } {
    const message = tx
      .prepare(
        "SELECT id, campaign_recipient_id FROM message WHERE provider = ? AND provider_message_id = ?",
      )
      .get(e.provider, e.providerMessageId) as
      { id: string; campaign_recipient_id: string } | undefined;
    if (!message) return { recorded: false };
    const inserted = tx
      .prepare(
        `INSERT OR IGNORE INTO delivery_event (id, message_id, provider, provider_event_id, kind, code, occurred_at, recorded_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        uuidv7(),
        message.id,
        e.provider,
        e.providerEventId,
        e.kind,
        e.code ?? null,
        e.occurredAt,
        now().toISOString(),
      );
    if (inserted.changes !== 1) return { recorded: false };
    if (e.kind === "bounced_hard" || e.kind === "complained") {
      const recipient = getRecipient(tx, message.campaign_recipient_id);
      const contact = recipient ? contactById(tx, recipient.contact_id) : undefined;
      if (contact?.emailHash) {
        applyOptOut(
          tx,
          {
            contactId: contact.id,
            emailHash: contact.emailHash,
            kind: e.kind === "bounced_hard" ? "hard_bounce" : "complaint",
            source: "provider_event",
            messageId: message.id,
          },
          now,
        );
      }
    }
    return { recorded: true };
  },
};
