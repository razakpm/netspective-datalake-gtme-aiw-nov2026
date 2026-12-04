import { z } from "zod";

// Feature 010 event payloads (data-model.md "Events"). Identifiers and codes only: no reply body, quote,
// subject, address or name appears in any event. Strict schemas so a text field cannot slip in.

const id = z.string().min(1);

export const ENGAGEMENT_CATEGORIES = [
  "external_signal",
  "first_party_digital",
  "human_confirmed_discovery",
  "internal_delivery_capacity",
] as const;
export type EngagementCategory = (typeof ENGAGEMENT_CATEGORIES)[number];

export const REPLY_CATEGORIES = [
  "interested",
  "question",
  "not_now",
  "wrong_person",
  "not_interested",
  "unsubscribe_request",
  "out_of_office",
  "auto_reply",
  "other",
] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];

export const UNSUBSCRIBE_EVENT_SOURCES = ["provider", "reply_rule", "reply_confirmed"] as const;
export type UnsubscribeEventSource = (typeof UNSUBSCRIBE_EVENT_SOURCES)[number];

export const EngagementRecordedPayload = z
  .object({
    engagement_event_id: id,
    account_id: id,
    kind: z.string().regex(/^[a-z_]{1,40}$/),
    category: z.enum(ENGAGEMENT_CATEGORIES),
  })
  .strict();
export const MessageRepliedPayload = z
  .object({ reply_id: id, message_id: id.nullable(), account_id: id.nullable() })
  .strict();
export const MessageUnsubscribedPayload = z
  .object({ contact_id: id, source: z.enum(UNSUBSCRIBE_EVENT_SOURCES) })
  .strict();
export const ReplyClassifiedPayload = z
  .object({
    reply_id: id,
    category: z.enum(REPLY_CATEGORIES),
    by: z.enum(["assistant", "operator"]),
  })
  .strict();
export const ReplySentPayload = z.object({ reply_id: id, draft_id: id }).strict();
export const BuyerStatementConfirmedPayload = z.object({ extract_id: id, signal_id: id }).strict();

export const FEATURE010_EVENT_PAYLOADS = {
  "engagement.recorded": EngagementRecordedPayload,
  "message.replied": MessageRepliedPayload,
  "message.unsubscribed": MessageUnsubscribedPayload,
  "reply.classified": ReplyClassifiedPayload,
  "reply.sent": ReplySentPayload,
  "buyer_statement.confirmed": BuyerStatementConfirmedPayload,
} as const;

export type EngagementRecorded = z.infer<typeof EngagementRecordedPayload>;
export const toEngagementRecordedPayload = (p: EngagementRecorded): EngagementRecorded =>
  EngagementRecordedPayload.parse(p);
export type MessageReplied = z.infer<typeof MessageRepliedPayload>;
export const toMessageRepliedPayload = (p: MessageReplied): MessageReplied =>
  MessageRepliedPayload.parse(p);
export type MessageUnsubscribed = z.infer<typeof MessageUnsubscribedPayload>;
export const toMessageUnsubscribedPayload = (p: MessageUnsubscribed): MessageUnsubscribed =>
  MessageUnsubscribedPayload.parse(p);
export type ReplyClassified = z.infer<typeof ReplyClassifiedPayload>;
export const toReplyClassifiedPayload = (p: ReplyClassified): ReplyClassified =>
  ReplyClassifiedPayload.parse(p);
export type ReplySent = z.infer<typeof ReplySentPayload>;
export const toReplySentPayload = (p: ReplySent): ReplySent => ReplySentPayload.parse(p);
export type BuyerStatementConfirmed = z.infer<typeof BuyerStatementConfirmedPayload>;
export const toBuyerStatementConfirmedPayload = (
  p: BuyerStatementConfirmed,
): BuyerStatementConfirmed => BuyerStatementConfirmedPayload.parse(p);
