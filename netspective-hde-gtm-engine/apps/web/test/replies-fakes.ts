import { vi } from "vitest";
import type { EngagementApi, EngagementEvent, WebhookSource } from "../src/lib/engagement-api.js";
import type { Draft, RepliesApi, Reply, ReplySummary } from "../src/lib/replies-api.js";

// Synthetic fakes for the feature 010 screens.
export const summary = (over: Partial<ReplySummary> = {}): ReplySummary => ({
  id: "r1",
  receivedAt: "2026-12-03T10:00:00Z",
  accountId: "acc-northvale",
  accountName: "Northvale HIE",
  category: "interested",
  categorySource: "assistant",
  hold: "none",
  matched: true,
  read: false,
  unsubscribeRule: "not_matched",
  optOutReview: null,
  preview: "Thanks, this is useful. Our integration lead Sam Pilot owns the rejection review.",
  ...over,
});
export const reply = (over: Partial<Reply> = {}): Reply => ({
  ...summary(),
  messageId: "m1",
  contactId: "ct1",
  matchMethod: "thread",
  fromOtherAddress: false,
  subject: "Re: A practical note on sender onboarding",
  newText:
    "Thanks, this is useful. Our integration lead Sam Pilot owns the rejection review.\nCould we book a session next month?",
  attachments: 0,
  autoSubmitted: false,
  analyses: [
    {
      id: "an1",
      source: "assistant",
      category: "interested",
      confidence: "medium",
      rationale: "The new text reads as interested.",
      injectionSuspected: false,
      droppedExtracts: 1,
      setBy: null,
      createdAt: "2026-12-03T10:01:00Z",
    },
  ],
  extracts: [
    {
      id: "ex1",
      kind: "owner",
      text: "Sam Pilot owns the rejection review",
      quote: "Our integration lead Sam Pilot owns the rejection review",
      status: "suggested",
      confirmedText: null,
      signalId: null,
      decidedBy: null,
      decidedAt: null,
    },
  ],
  draftId: null,
  ...over,
});
export const draft = (over: Partial<Draft> = {}): Draft => ({
  id: "d1",
  replyId: "r1",
  state: "draft",
  currentVersionNo: 1,
  lockNo: 1,
  versions: [
    {
      versionNo: 1,
      statements: [
        {
          id: "s1",
          kind: "substantive",
          text: "Rejection review is where sender onboarding slows.",
        },
      ],
      textHash: "h1",
      findings: [],
      source: "human",
      createdBy: "u1",
      createdAt: "2026-12-03T10:02:00Z",
    },
  ],
  approval: null,
  covered: false,
  sends: [],
  refusal: null,
  ...over,
});
export function fakeRepliesApi(over: Partial<RepliesApi> = {}): RepliesApi {
  return {
    list: vi.fn().mockResolvedValue({ items: [summary()] }),
    get: vi.fn().mockResolvedValue(reply()),
    markRead: vi.fn().mockResolvedValue(reply({ read: true })),
    link: vi.fn().mockResolvedValue(reply()),
    classify: vi.fn().mockResolvedValue(reply()),
    decideOptOut: vi.fn().mockResolvedValue(reply()),
    decideExtract: vi.fn().mockResolvedValue(reply().extracts[0]!),
    createDraft: vi.fn().mockResolvedValue(draft()),
    getDraft: vi.fn().mockResolvedValue(draft()),
    saveDraft: vi.fn().mockResolvedValue(draft()),
    approveDraft: vi.fn().mockResolvedValue(draft({ state: "approved", covered: true })),
    sendDraft: vi.fn().mockResolvedValue(draft({ state: "sent", covered: true })),
    cancelDraft: vi.fn().mockResolvedValue(draft({ state: "cancelled" })),
    ...over,
  };
}
export const engagementEvent = (over: Partial<EngagementEvent> = {}): EngagementEvent => ({
  id: "e1",
  accountId: "acc-northvale",
  contactId: "ct1",
  category: "first_party_digital",
  kind: "replied",
  strength: 80,
  reliable: true,
  weightsVersion: "engagement-weights-1",
  source: { type: "reply", ref: "r1" },
  occurredAt: "2026-12-03T10:00:00Z",
  ...over,
});
export const source = (over: Partial<WebhookSource> = {}): WebhookSource => ({
  key: "ses-events",
  sourceType: "ses_events",
  verificationMode: "sns",
  enabled: true,
  secretConfigured: false,
  previousSecretUntil: null,
  topicArns: ["arn:aws:sns:us-east-1:000000000000:ses-events"],
  windowSeconds: 3600,
  maxBodyBytes: 262144,
  ...over,
});
export function fakeEngagementApi(over: Partial<EngagementApi> = {}): EngagementApi {
  return {
    accountHistory: vi.fn().mockResolvedValue({
      weightsVersion: "engagement-weights-1",
      items: [
        engagementEvent(),
        engagementEvent({
          id: "e2",
          kind: "opened",
          strength: 2,
          reliable: false,
          occurredAt: "2026-12-02T10:00:00Z",
        }),
      ],
    }),
    contactHistory: vi
      .fn()
      .mockResolvedValue({ weightsVersion: "engagement-weights-1", items: [] }),
    sources: vi.fn().mockResolvedValue({ items: [source()] }),
    updateSource: vi.fn().mockResolvedValue(source()),
    events: vi.fn().mockResolvedValue({
      items: [
        {
          id: "we1",
          source: "ses-events",
          deliveryId: "sns-1",
          receivedAt: "2026-12-03T10:00:00Z",
          verification: "verified",
          failureCode: null,
          processing: "processed",
          kind: "delivered",
          duplicateCount: 0,
        },
      ],
    }),
    subscriptions: vi.fn().mockResolvedValue({
      items: [
        {
          id: "sub1",
          source: "ses-events",
          topicArn: "arn:aws:sns:us-east-1:000000000000:ses-events",
          status: "pending",
          decidedBy: null,
          decidedAt: null,
        },
      ],
    }),
    decideSubscription: vi.fn().mockResolvedValue({}),
    ...over,
  };
}
