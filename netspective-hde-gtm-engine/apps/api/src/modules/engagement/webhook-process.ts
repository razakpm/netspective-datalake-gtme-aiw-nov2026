import type { SqliteDatabase, Tx } from "@gtm/db";
import { normaliseSesEvent, type EmailEventKind } from "@gtm/domain";
import { recordAudit } from "../audit/index.js";
import { DeliveryEvents, messageByProviderId } from "../campaigns/index.js";
import { applyOptOut, contactById } from "../contacts/index.js";
import { recordEngagement } from "./engagement-events.js";

// Processing of stored, verified deliveries (feature 010, research R-04). Idempotent: an event already
// processed is left alone; a delivery for an unknown message waits as `unmatched` until rematched; a
// processing error marks it `failed` and the job retries from the raw copy. Opt-outs go through feature 009's
// one path (`DeliveryEvents.record`, `applyOptOut`).

interface EventRow {
  id: string;
  source_id: string;
  delivery_id: string;
  verification: string;
  processing: string;
  raw_body: string | null;
  received_at: string;
  source_type: "ses_events" | "ses_inbound" | "generic_events" | "generic_inbound";
}

export type InboundHandler = (tx: Tx, event: EventRow) => "processed" | "unmatched" | "ignored";

const DELIVERY_KINDS = new Set<EmailEventKind>([
  "delivered",
  "deferred",
  "bounced_hard",
  "bounced_soft",
  "complained",
  "rejected",
]);

export class WebhookProcessor {
  inbound: InboundHandler | null = null;

  constructor(
    private readonly db: SqliteDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private load(tx: Tx, id: string): EventRow | undefined {
    return tx
      .prepare(
        `SELECT e.id, e.source_id, e.delivery_id, e.verification, e.processing, e.raw_body, e.received_at, s.source_type
         FROM webhook_event e JOIN webhook_source s ON s.id = e.source_id WHERE e.id = ?`,
      )
      .get(id) as EventRow | undefined;
  }

  /** The `webhooks.process` job. */
  process(eventId: string): "processed" | "unmatched" | "ignored" | "skipped" {
    try {
      return this.db.transaction((tx) => {
        const e = this.load(tx, eventId);
        if (!e || !["pending", "unmatched", "failed"].includes(e.processing)) return "skipped";
        const inbound = e.source_type === "ses_inbound" || e.source_type === "generic_inbound";
        if (inbound) {
          if (!this.inbound) return "skipped";
          if (e.verification !== "verified") return this.mark(tx, e.id, "ignored", null);
          const r = this.inbound(tx, e);
          return this.mark(tx, e.id, r, r === "ignored" ? null : "replied");
        }
        if (e.verification !== "verified" || !e.raw_body)
          return this.mark(tx, e.id, "ignored", null);
        return this.processEmailEvent(tx, e);
      });
    } catch (error) {
      this.db.transaction((tx) => {
        tx.prepare(
          "UPDATE webhook_event SET processing = 'failed' WHERE id = ? AND processing <> 'processed'",
        ).run(eventId);
      });
      throw error;
    }
  }

  private mark(
    tx: Tx,
    id: string,
    processing: "processed" | "unmatched" | "ignored",
    kind: string | null,
  ) {
    tx.prepare(
      "UPDATE webhook_event SET processing = ?, processed_at = ?, kind = COALESCE(?, kind) WHERE id = ?",
    ).run(processing, processing === "unmatched" ? null : this.now().toISOString(), kind, id);
    return processing;
  }

  private processEmailEvent(tx: Tx, e: EventRow): "processed" | "unmatched" | "ignored" {
    let record: unknown;
    try {
      const body = JSON.parse(e.raw_body!) as Record<string, unknown>;
      // SES events arrive wrapped in an SNS envelope; the generic (fake) source posts the record itself.
      record = e.source_type === "ses_events" ? JSON.parse(String(body["Message"])) : body;
    } catch {
      return this.mark(tx, e.id, "ignored", null);
    }
    const n = normaliseSesEvent(record);
    if (n.ignored) return this.mark(tx, e.id, "ignored", null);
    const provider = e.source_type === "ses_events" ? "ses" : "fake";
    const message = messageByProviderId(tx, provider, n.providerMessageId);
    if (!message) return this.mark(tx, e.id, "unmatched", n.kind);
    const occurredAt = n.occurredAt || e.received_at;
    if (DELIVERY_KINDS.has(n.kind)) {
      DeliveryEvents.record(
        tx,
        {
          provider,
          providerEventId: e.delivery_id,
          providerMessageId: n.providerMessageId,
          kind: n.kind as
            "delivered" | "deferred" | "bounced_hard" | "bounced_soft" | "complained" | "rejected",
          occurredAt,
        },
        this.now,
      );
    }
    if (n.kind === "unsubscribed") {
      const contact = contactById(tx, message.contactId);
      if (contact?.emailHash) {
        applyOptOut(
          tx,
          {
            contactId: contact.id,
            emailHash: contact.emailHash,
            kind: "unsubscribe",
            source: "provider_event",
            messageId: message.messageId,
          },
          this.now,
        );
      }
    }
    recordEngagement(
      tx,
      {
        accountId: message.accountId,
        contactId: message.contactId,
        kind: n.kind,
        sourceType: "webhook",
        sourceRef: e.id,
        occurredAt,
      },
      this.now,
    );
    recordAudit(
      tx,
      {
        actorId: null,
        actorType: "system",
        action: "webhook.process",
        entityType: "webhook_event",
        entityId: e.id,
        outcome: "success",
        after: { kind: n.kind },
        correlationId: null,
      },
      this.now,
    );
    return this.mark(tx, e.id, "processed", n.kind);
  }

  /** The `webhooks.rematch` tick: try every unmatched delivery again. */
  rematch(): number {
    const ids = this.db.raw
      .prepare(
        "SELECT id FROM webhook_event WHERE processing = 'unmatched' ORDER BY received_at LIMIT 500",
      )
      .all() as { id: string }[];
    let processed = 0;
    for (const { id } of ids) if (this.process(id) === "processed") processed++;
    return processed;
  }
}
