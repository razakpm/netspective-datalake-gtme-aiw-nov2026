import type { Tx } from "@gtm/db";
import {
  toContactUnsubscribedPayload,
  toMessageUnsubscribedPayload,
  type OptOutKind,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { writeOutbox } from "../../platform/events/outbox.js";
import { recordAudit } from "../audit/index.js";
import { insertSuppression } from "./repository.js";
import { checkSuppression } from "./suppression.js";

// Feature 009 opt-outs (research R-12, R-16): an unsubscribe, a hard bounce or a complaint is recorded once
// as an `email_optout` row AND a feature 002 suppression on the email hash, in the caller's transaction, so
// every feature (routing, campaigns) honours it at once and every contact sharing the address is covered.
// Repeating it adds nothing. It is a system action: the recipient or the provider caused it, not a user.

export interface OptOutInput {
  /** Null for a reply from an address that is not a contact (feature 010): the address is still suppressed. */
  contactId: string | null;
  emailHash: string;
  kind: OptOutKind;
  source: "link" | "one_click" | "provider_event" | "reply";
  messageId?: string | null | undefined;
  /** Feature 010: an operator confirmed an opt-out the assistant suggested (source `reply`). */
  confirmedByOperator?: boolean | undefined;
  correlationId?: string | null | undefined;
}

export interface OptOutResult {
  /** False when the same opt-out was already recorded and the address already suppressed. */
  applied: boolean;
}

const REASON: Record<OptOutKind, string> = {
  unsubscribe: "email_unsubscribe",
  hard_bounce: "email_hard_bounce",
  complaint: "email_complaint",
};

export function applyOptOut(tx: Tx, input: OptOutInput, now: () => Date): OptOutResult {
  const at = now().toISOString();
  const known = tx
    .prepare("SELECT 1 FROM email_optout WHERE email_hash = ? AND kind = ? LIMIT 1")
    .get(input.emailHash, input.kind);
  const suppressed = checkSuppression(tx, {
    contactId: input.contactId,
    emailHash: input.emailHash,
  }).suppressed;
  if (known && suppressed) return { applied: false };

  if (!known) {
    tx.prepare(
      `INSERT INTO email_optout (id, contact_id, email_hash, kind, source, message_id, recorded_at)
       VALUES (?,?,?,?,?,?,?)`,
    ).run(
      uuidv7(),
      input.contactId,
      input.emailHash,
      input.kind,
      input.source,
      input.messageId ?? null,
      at,
    );
  }
  if (!suppressed) {
    insertSuppression(tx, {
      id: uuidv7(),
      scope: "contact",
      contactId: null,
      accountId: null,
      emailHash: input.emailHash,
      action: "add",
      reason: REASON[input.kind],
      recordedBy: "system",
      recordedAt: at,
    });
  }
  if (input.contactId)
    writeOutbox(
      tx,
      {
        type: "contact.unsubscribed",
        actor: { id: null, type: "system" },
        correlation_id: input.correlationId ?? null,
        causation_id: null,
        idempotency_key: null,
        provenance: { source: "contacts" },
        payload: toContactUnsubscribedPayload({ contact_id: input.contactId, kind: input.kind }),
      },
      now,
    );
  // Feature 010: provider and reply opt-outs also announce `message.unsubscribed` (unsubscribe links do not).
  const eventSource =
    input.source === "provider_event"
      ? "provider"
      : input.source === "reply"
        ? input.confirmedByOperator
          ? "reply_confirmed"
          : "reply_rule"
        : null;
  if (eventSource && input.contactId) {
    writeOutbox(
      tx,
      {
        type: "message.unsubscribed",
        actor: { id: null, type: "system" },
        correlation_id: input.correlationId ?? null,
        causation_id: null,
        idempotency_key: null,
        provenance: { source: "contacts" },
        payload: toMessageUnsubscribedPayload({ contact_id: input.contactId, source: eventSource }),
      },
      now,
    );
  }
  recordAudit(
    tx,
    {
      actorId: null,
      actorType: "system",
      action: "contact.opt_out",
      entityType: input.contactId ? "contact" : "email_optout",
      entityId: input.contactId,
      outcome: "success",
      after: { kind: input.kind, source: input.source },
      correlationId: input.correlationId ?? null,
    },
    now,
  );
  return { applied: true };
}

/** The email opt-outs recorded for a contact or its email hash (read only; feature 009 eligibility). */
export function optOutsOf(
  tx: Tx,
  contactId: string,
  emailHash: string | null,
): { kind: OptOutKind; recordedAt: string }[] {
  return (
    tx
      .prepare(
        "SELECT kind, recorded_at FROM email_optout WHERE contact_id = ? OR (? IS NOT NULL AND email_hash = ?) ORDER BY recorded_at",
      )
      .all(contactId, emailHash, emailHash) as { kind: OptOutKind; recorded_at: string }[]
  ).map((r) => ({ kind: r.kind, recordedAt: r.recorded_at }));
}
