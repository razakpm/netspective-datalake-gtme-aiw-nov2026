import { z } from "zod";

// Feature 009 event payloads (data-model.md "Events"). Identifiers and codes only: no address, name, subject,
// text, note or amount appears in any event. Strict schemas so a text field cannot slip in.

const id = z.string().min(1);

/** Why a recipient is not eligible (research R-08), in evaluation order. */
export const ELIGIBILITY_REASONS = [
  "account_suppressed",
  "contact_suppressed",
  "unsubscribed",
  "permission_refused",
  "account_excluded",
  "fit_not_priority",
  "personal_email",
  "contact_erased",
  "hard_bounce",
  "complaint",
  "jurisdiction_not_covered",
] as const;
export type EligibilityReason = (typeof ELIGIBILITY_REASONS)[number];

/** Why the send job skipped a queued message (research R-14): eligibility, or a lapsed approval or claim. */
export const SKIP_CODES = [
  ...ELIGIBILITY_REASONS,
  "approval_missing",
  "approval_stale",
  "content_not_approved",
  "claim_not_usable",
] as const;
export type SkipCode = (typeof SKIP_CODES)[number];

export const OPTOUT_KINDS = ["unsubscribe", "hard_bounce", "complaint"] as const;
export type OptOutKind = (typeof OPTOUT_KINDS)[number];

export const EMAIL_PROVIDERS = ["fake", "mailpit", "ses"] as const;

export const ContentApprovedPayload = z
  .object({ content_asset_id: id, version_no: z.number().int().min(1), opportunity_id: id })
  .strict();
export const CampaignApprovedPayload = z.object({ campaign_id: id, approval_id: id }).strict();
export const MessageQueuedPayload = z.object({ message_id: id, campaign_id: id }).strict();
export const MessageSentPayload = z
  .object({ message_id: id, campaign_id: id, provider: z.enum(EMAIL_PROVIDERS) })
  .strict();
export const MessageSkippedPayload = z
  .object({ message_id: id, campaign_id: id, reason: z.enum(SKIP_CODES) })
  .strict();
export const ContactUnsubscribedPayload = z
  .object({ contact_id: id, kind: z.enum(OPTOUT_KINDS) })
  .strict();

export const FEATURE009_EVENT_PAYLOADS = {
  "content.approved": ContentApprovedPayload,
  "campaign.approved": CampaignApprovedPayload,
  "message.queued": MessageQueuedPayload,
  "message.sent": MessageSentPayload,
  "message.skipped": MessageSkippedPayload,
  "contact.unsubscribed": ContactUnsubscribedPayload,
} as const;

export type ContentApproved = z.infer<typeof ContentApprovedPayload>;
export const toContentApprovedPayload = (p: ContentApproved): ContentApproved =>
  ContentApprovedPayload.parse(p);
export type CampaignApproved = z.infer<typeof CampaignApprovedPayload>;
export const toCampaignApprovedPayload = (p: CampaignApproved): CampaignApproved =>
  CampaignApprovedPayload.parse(p);
export type MessageQueued = z.infer<typeof MessageQueuedPayload>;
export const toMessageQueuedPayload = (p: MessageQueued): MessageQueued =>
  MessageQueuedPayload.parse(p);
export type MessageSent = z.infer<typeof MessageSentPayload>;
export const toMessageSentPayload = (p: MessageSent): MessageSent => MessageSentPayload.parse(p);
export type MessageSkipped = z.infer<typeof MessageSkippedPayload>;
export const toMessageSkippedPayload = (p: MessageSkipped): MessageSkipped =>
  MessageSkippedPayload.parse(p);
export type ContactUnsubscribed = z.infer<typeof ContactUnsubscribedPayload>;
export const toContactUnsubscribedPayload = (p: ContactUnsubscribed): ContactUnsubscribed =>
  ContactUnsubscribedPayload.parse(p);
