import { describe, expect, it } from "vitest";
import {
  FEATURE009_EVENT_PAYLOADS,
  OPTOUT_KINDS,
  SKIP_CODES,
  toCampaignApprovedPayload,
  toContactUnsubscribedPayload,
  toContentApprovedPayload,
  toMessageQueuedPayload,
  toMessageSentPayload,
  toMessageSkippedPayload,
} from "../../src/index.js";

// Task T010: strict identifier-only payloads for feature 009.
const P = FEATURE009_EVENT_PAYLOADS;
const valid = {
  "content.approved": { content_asset_id: "as1", version_no: 2, opportunity_id: "op1" },
  "campaign.approved": { campaign_id: "c1", approval_id: "a1" },
  "message.queued": { message_id: "m1", campaign_id: "c1" },
  "message.sent": { message_id: "m1", campaign_id: "c1", provider: "fake" },
  "message.skipped": { message_id: "m1", campaign_id: "c1", reason: "unsubscribed" },
  "contact.unsubscribed": { contact_id: "ct1", kind: "unsubscribe" },
} as const;
const types = Object.keys(valid) as (keyof typeof valid)[];

describe("feature 009 event payloads", () => {
  it("registers the six event types", () => {
    expect(Object.keys(P).sort()).toEqual([...types].sort());
  });
  it.each(types)("%s accepts identifiers and codes only", (type) => {
    expect(P[type].parse(valid[type])).toEqual(valid[type]);
  });
  it.each(types)("%s refuses an address, a name, a subject, text, a note or an amount", (type) => {
    for (const extra of ["email", "address", "name", "subject", "text", "note", "amount"]) {
      expect(P[type].safeParse({ ...valid[type], [extra]: "something" }).success).toBe(false);
    }
  });
  it("takes reason and kind from fixed lists", () => {
    for (const reason of SKIP_CODES) {
      expect(P["message.skipped"].safeParse({ ...valid["message.skipped"], reason }).success).toBe(
        true,
      );
    }
    expect(
      P["message.skipped"].safeParse({ ...valid["message.skipped"], reason: "felt like it" })
        .success,
    ).toBe(false);
    for (const kind of OPTOUT_KINDS) {
      expect(P["contact.unsubscribed"].safeParse({ contact_id: "ct1", kind }).success).toBe(true);
    }
    expect(P["contact.unsubscribed"].safeParse({ contact_id: "ct1", kind: "angry" }).success).toBe(
      false,
    );
    expect(
      P["message.sent"].safeParse({ ...valid["message.sent"], provider: "smtp" }).success,
    ).toBe(false);
    expect(
      P["content.approved"].safeParse({ ...valid["content.approved"], version_no: 0 }).success,
    ).toBe(false);
    for (const type of types) expect(P[type].safeParse({}).success).toBe(false);
  });
});

describe("payload builders", () => {
  it("parse valid payloads and refuse extra fields", () => {
    expect(toContentApprovedPayload(valid["content.approved"])).toEqual(valid["content.approved"]);
    expect(toCampaignApprovedPayload(valid["campaign.approved"])).toEqual(
      valid["campaign.approved"],
    );
    expect(toMessageQueuedPayload(valid["message.queued"])).toEqual(valid["message.queued"]);
    expect(toMessageSentPayload(valid["message.sent"])).toEqual(valid["message.sent"]);
    expect(toMessageSkippedPayload(valid["message.skipped"])).toEqual(valid["message.skipped"]);
    expect(toContactUnsubscribedPayload(valid["contact.unsubscribed"])).toEqual(
      valid["contact.unsubscribed"],
    );
    expect(() =>
      toMessageQueuedPayload({ ...valid["message.queued"], email: "a@example.org" } as never),
    ).toThrow();
  });
});
