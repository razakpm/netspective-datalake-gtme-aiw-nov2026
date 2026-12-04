import { describe, expect, it } from "vitest";
import {
  FEATURE010_EVENT_PAYLOADS,
  REPLY_CATEGORIES,
  toBuyerStatementConfirmedPayload,
  toEngagementRecordedPayload,
  toMessageRepliedPayload,
  toMessageUnsubscribedPayload,
  toReplyClassifiedPayload,
  toReplySentPayload,
} from "../../src/index.js";

// Feature 010 task T010: strict identifier-only payloads.
const P = FEATURE010_EVENT_PAYLOADS;
const valid = {
  "engagement.recorded": {
    engagement_event_id: "g1",
    account_id: "a1",
    kind: "replied",
    category: "first_party_digital",
  },
  "message.replied": { reply_id: "r1", message_id: "m1", account_id: "a1" },
  "message.unsubscribed": { contact_id: "ct1", source: "reply_rule" },
  "reply.classified": { reply_id: "r1", category: "interested", by: "assistant" },
  "reply.sent": { reply_id: "r1", draft_id: "d1" },
  "buyer_statement.confirmed": { extract_id: "x1", signal_id: "s1" },
} as const;
const types = Object.keys(valid) as (keyof typeof valid)[];

describe("feature 010 event payloads", () => {
  it("registers the six event types", () => {
    expect(Object.keys(P).sort()).toEqual([...types].sort());
  });
  it.each(types)("%s accepts identifiers and codes only", (type) => {
    expect(P[type].parse(valid[type])).toEqual(valid[type]);
  });
  it.each(types)("%s refuses a body, a quote, a subject, an address or a name", (type) => {
    for (const extra of ["body", "text", "quote", "subject", "email", "address", "name"]) {
      expect(P[type].safeParse({ ...valid[type], [extra]: "something" }).success).toBe(false);
    }
  });
  it("takes codes from fixed lists and allows an unmatched reply", () => {
    expect(
      P["message.replied"].safeParse({ reply_id: "r1", message_id: null, account_id: null })
        .success,
    ).toBe(true);
    expect(P["message.unsubscribed"].safeParse({ contact_id: "c", source: "link" }).success).toBe(
      false,
    );
    for (const category of REPLY_CATEGORIES) {
      expect(
        P["reply.classified"].safeParse({ reply_id: "r", category, by: "operator" }).success,
      ).toBe(true);
    }
    expect(
      P["reply.classified"].safeParse({ reply_id: "r", category: "qualified", by: "operator" })
        .success,
    ).toBe(false);
    expect(
      P["engagement.recorded"].safeParse({ ...valid["engagement.recorded"], category: "intent" })
        .success,
    ).toBe(false);
    expect(
      P["engagement.recorded"].safeParse({
        ...valid["engagement.recorded"],
        kind: "Replied with text",
      }).success,
    ).toBe(false);
  });
  it("builds payloads and refuses extra fields", () => {
    expect(toEngagementRecordedPayload(valid["engagement.recorded"])).toEqual(
      valid["engagement.recorded"],
    );
    expect(toMessageRepliedPayload(valid["message.replied"])).toEqual(valid["message.replied"]);
    expect(toMessageUnsubscribedPayload(valid["message.unsubscribed"])).toEqual(
      valid["message.unsubscribed"],
    );
    expect(toReplyClassifiedPayload(valid["reply.classified"])).toEqual(valid["reply.classified"]);
    expect(toReplySentPayload(valid["reply.sent"])).toEqual(valid["reply.sent"]);
    expect(toBuyerStatementConfirmedPayload(valid["buyer_statement.confirmed"])).toEqual(
      valid["buyer_statement.confirmed"],
    );
    expect(() => toReplySentPayload({ ...valid["reply.sent"], body: "x" } as never)).toThrow();
  });
});
