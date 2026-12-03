import type { Tx } from "@gtm/db";
import {
  toCampaignApprovedPayload,
  toMessageQueuedPayload,
  toMessageSentPayload,
  toMessageSkippedPayload,
  type ActorType,
  type SkipCode,
} from "@gtm/domain";
import { writeOutbox } from "../../platform/events/outbox.js";

// Outbox events of the campaigns module (feature 009). Identifiers and codes only, written in the same
// transaction as the change they announce. `contact.unsubscribed` is written by contacts.applyOptOut.

export interface EventCtx {
  userId: string | null;
  actorType: ActorType;
  correlationId: string | null;
  now?: (() => Date) | undefined;
}

function emit(tx: Tx, c: EventCtx, type: string, payload: Record<string, unknown>, key?: string) {
  writeOutbox(
    tx,
    {
      type,
      actor: { id: c.userId, type: c.actorType },
      correlation_id: c.correlationId,
      causation_id: null,
      idempotency_key: key ?? null,
      provenance: { source: "campaigns" },
      payload,
    },
    c.now,
  );
}

export const emitCampaignApproved = (tx: Tx, c: EventCtx, campaignId: string, approvalId: string) =>
  emit(
    tx,
    c,
    "campaign.approved",
    toCampaignApprovedPayload({ campaign_id: campaignId, approval_id: approvalId }),
  );

export const emitMessageQueued = (tx: Tx, c: EventCtx, messageId: string, campaignId: string) =>
  emit(
    tx,
    c,
    "message.queued",
    toMessageQueuedPayload({ message_id: messageId, campaign_id: campaignId }),
  );

export const emitMessageSent = (
  tx: Tx,
  c: EventCtx,
  messageId: string,
  campaignId: string,
  provider: "fake" | "mailpit" | "ses",
) =>
  emit(
    tx,
    c,
    "message.sent",
    toMessageSentPayload({ message_id: messageId, campaign_id: campaignId, provider }),
  );

export const emitMessageSkipped = (
  tx: Tx,
  c: EventCtx,
  messageId: string,
  campaignId: string,
  reason: SkipCode,
) =>
  emit(
    tx,
    c,
    "message.skipped",
    toMessageSkippedPayload({ message_id: messageId, campaign_id: campaignId, reason }),
  );
