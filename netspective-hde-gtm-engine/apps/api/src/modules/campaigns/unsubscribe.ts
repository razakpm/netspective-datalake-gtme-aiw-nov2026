import type { SqliteDatabase } from "@gtm/db";
import { readToken, tokenHash } from "@gtm/domain";
import { applyOptOut, contactById } from "../contacts/index.js";
import { currentMessage, getRecipient } from "./repository.js";
import { activeIdentity } from "./settings.js";

// Public unsubscribe (feature 009 US8, research R-12). No sign-in. A valid and a bad token get the same
// generic answer, so a token's existence is not revealed. Performing it records the opt-out and a
// suppression at once (contacts.applyOptOut), marks the token used once and is safe to repeat.

const GENERIC =
  "If this link was sent to you, you will not receive further emails from us. You can close this page.";

export class UnsubscribeService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly key: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  describe(): { organisation: string; message: string } {
    return {
      organisation: activeIdentity(this.db.raw)?.fromName ?? "Netspective",
      message: GENERIC,
    };
  }

  perform(token: string, via: "link" | "one_click"): { organisation: string; message: string } {
    const recipientId = readToken(token, this.key);
    if (recipientId) {
      this.db.transaction((tx) => {
        const row = tx
          .prepare(
            "SELECT id, used_at FROM unsubscribe_token WHERE token_hash = ? AND campaign_recipient_id = ?",
          )
          .get(tokenHash(token), recipientId) as { id: string; used_at: string | null } | undefined;
        if (!row) return;
        const recipient = getRecipient(tx, recipientId);
        const contact = recipient ? contactById(tx, recipient.contact_id) : undefined;
        if (!recipient || !contact?.emailHash) return;
        const at = this.now().toISOString();
        if (!row.used_at) {
          tx.prepare("UPDATE unsubscribe_token SET used_at = ?, used_via = ? WHERE id = ?").run(
            at,
            via,
            row.id,
          );
        }
        applyOptOut(
          tx,
          {
            contactId: contact.id,
            emailHash: contact.emailHash,
            kind: "unsubscribe",
            source: via,
            messageId: currentMessage(tx, recipient.id)?.id ?? null,
          },
          this.now,
        );
      });
    }
    return this.describe();
  }
}
