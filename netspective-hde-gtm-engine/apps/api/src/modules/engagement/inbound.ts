import type { Tx } from "@gtm/db";
import {
  detectUnsubscribe,
  guardValue,
  keyedEmailHash,
  matchReply,
  newText,
  readMime,
  toMessageRepliedPayload,
  UNSUBSCRIBE_RULES_VERSION,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { writeOutbox } from "../../platform/events/outbox.js";
import { recordAudit } from "../audit/index.js";
import {
  latestMessageToHash,
  messageByThreadRef,
  type SentMessageRef,
} from "../campaigns/index.js";
import { applyOptOut, contactById, contactIdByEmailHash } from "../contacts/index.js";
import { recordEngagement } from "./engagement-events.js";

// Inbound replies (feature 010, research R-05 to R-09; spec FR-015 to FR-020). The `ses_inbound` source carries
// the raw MIME message Base64-encoded in an SNS notification; the `generic_inbound` (fake) source posts the raw
// MIME message itself. In one transaction: read the message, keep only the new text, match it (thread, then
// address within the window, else unmatched), run the PHI check (a hit holds the reply with no readable text),
// run the fixed opt-out rule on the new text and suppress the SENDER's address before anything else, then
// store the reply, its engagement event and `message.replied`. Nothing here calls a model. Attachments are
// counted, never kept.

export interface InboundSettings {
  hashKey: string;
  matchWindowDays: number;
}

export interface InboundEvent {
  id: string;
  source_type: string;
  raw_body: string | null;
  received_at: string;
}

/** The raw MIME message in a stored inbound delivery, or null when it cannot be read. */
export function decodeInbound(sourceType: string, raw: string | null): string | null {
  if (raw === null) return null;
  if (sourceType === "generic_inbound") return raw;
  if (sourceType !== "ses_inbound") return null;
  try {
    const envelope = JSON.parse(raw) as { Message?: unknown };
    const notice = JSON.parse(String(envelope.Message)) as {
      content?: unknown;
      receipt?: { action?: { encoding?: unknown } };
    };
    if (typeof notice.content !== "string") return null;
    return notice.receipt?.action?.encoding === "BASE64"
      ? Buffer.from(notice.content, "base64").toString("utf8")
      : notice.content;
  } catch {
    return null;
  }
}

const UNKNOWN_SENDER = "unknown-sender";

export class InboundReplies {
  constructor(
    private readonly settings: InboundSettings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The processor's hook for a stored inbound delivery. */
  handle = (tx: Tx, e: InboundEvent): "processed" | "ignored" => {
    if (tx.prepare("SELECT 1 FROM inbound_reply WHERE webhook_event_id = ?").get(e.id))
      return "processed";
    const mime = decodeInbound(e.source_type, e.raw_body);
    if (mime === null) return "ignored";
    this.store(tx, { eventId: e.id, mime, receivedAt: e.received_at, oversized: false });
    return "processed";
  };

  /**
   * Stores one reply. An oversized reply (`oversized`) is given only the part that could be read within the
   * size limit: it is kept with no text, and the opt-out rule still runs on that part (spec edge case).
   */
  store(
    tx: Tx,
    input: { eventId: string; mime: string; receivedAt: string; oversized: boolean },
  ): string {
    const m = readMime(input.mime);
    const from = m.fromAddress?.trim().toLowerCase() || null;
    const fromHash = from ? keyedEmailHash(from, this.settings.hashKey) : UNKNOWN_SENDER;
    const match = matchReply<SentMessageRef>(
      { inReplyTo: m.inReplyTo, references: m.references },
      {
        byThreadRef: (ref) => messageByThreadRef(tx, ref),
        byAddressSince: (since) =>
          from ? latestMessageToHash(tx, fromHash, since.toISOString()) : null,
      },
      this.now(),
      this.settings.matchWindowDays,
    );
    const message = match.message;
    const recipient = message ? contactById(tx, message.contactId) : undefined;
    const fromOther = message !== null && from !== null && recipient?.emailHash !== fromHash;

    const fresh = newText(m.text);
    const rule = detectUnsubscribe(fresh);
    const held =
      !input.oversized &&
      guardValue({ subject: m.subject ?? "", text: m.text }).decision !== "allow";
    const hold = input.oversized ? "oversized" : held ? "held_phi" : "none";
    const id = uuidv7();

    // The opt-out comes first: the sender's address is suppressed whatever happens next (FR-020).
    if (rule.matched && from) {
      const contactId =
        recipient && recipient.emailHash === fromHash
          ? recipient.id
          : contactIdByEmailHash(tx, fromHash);
      applyOptOut(
        tx,
        {
          contactId,
          emailHash: fromHash,
          kind: "unsubscribe",
          source: "reply",
          messageId: message?.messageId ?? null,
        },
        this.now,
      );
    }

    const keepText = hold === "none";
    tx.prepare(
      `INSERT INTO inbound_reply (id, webhook_event_id, message_id, account_id, contact_id, match_method,
         from_address, from_hash, from_other_address, subject, message_id_header, new_text, full_text, attachments,
         auto_submitted, hold, unsubscribe_rule, unsubscribe_rule_id, unsubscribe_rule_version, received_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      input.eventId,
      message?.messageId ?? null,
      message?.accountId ?? null,
      message?.contactId ?? null,
      match.method,
      from ? from.slice(0, 320) : null,
      fromHash,
      fromOther ? 1 : 0,
      keepText && m.subject ? m.subject.slice(0, 300) : null,
      m.messageId ? m.messageId.slice(0, 998) : null,
      keepText ? fresh : null,
      keepText ? m.text : null,
      m.attachments,
      m.autoSubmitted ? 1 : 0,
      hold,
      rule.matched ? "matched" : "not_matched",
      rule.matched ? rule.ruleId : null,
      UNSUBSCRIBE_RULES_VERSION,
      input.receivedAt,
    );

    // A held reply keeps nothing readable anywhere: the raw copy of the delivery goes too (FR-016).
    if (hold === "held_phi") {
      tx.prepare(
        "UPDATE webhook_event SET raw_body = NULL, raw_headers_json = NULL, body_removed_at = ? WHERE id = ?",
      ).run(this.now().toISOString(), input.eventId);
    }

    if (message) {
      recordEngagement(
        tx,
        {
          accountId: message.accountId,
          contactId: message.contactId,
          kind: m.outOfOffice ? "out_of_office" : m.autoSubmitted ? "auto_replied" : "replied",
          sourceType: "reply",
          sourceRef: id,
          occurredAt: input.receivedAt,
        },
        this.now,
      );
    }
    writeOutbox(
      tx,
      {
        type: "message.replied",
        actor: { id: null, type: "system" },
        correlation_id: null,
        causation_id: null,
        idempotency_key: `message.replied:${id}`,
        provenance: { source: "engagement" },
        payload: toMessageRepliedPayload({
          reply_id: id,
          message_id: message?.messageId ?? null,
          account_id: message?.accountId ?? null,
        }),
      },
      this.now,
    );
    recordAudit(
      tx,
      {
        actorId: null,
        actorType: "system",
        action: "reply.receive",
        entityType: "inbound_reply",
        entityId: id,
        outcome: "success",
        after: {
          match_method: match.method,
          hold,
          unsubscribe_rule: rule.matched ? rule.ruleId : null,
          attachments: m.attachments,
        },
        correlationId: null,
      },
      this.now,
    );
    return id;
  }
}
