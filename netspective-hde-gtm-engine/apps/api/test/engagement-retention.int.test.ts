import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildEngagementHarness, FIXTURES } from "../test-support/engagement-harness.js";

// Feature 010 task T050 (quickstart V36): three months (90 days) of webhook bodies and reply text, then removal.
const eml = (name: string) => readFileSync(join(FIXTURES, "mime", `${name}.eml`), "utf8");

describe("retention of webhook bodies and reply text", () => {
  it("V36: removes bodies and text after 90 days only, keeps everything else, audits counts, and is idempotent", async () => {
    const x = await buildEngagementHarness();
    const thread = (
      x.h.db.raw.prepare("SELECT thread_ref FROM message WHERE state = 'sent' LIMIT 1").get() as {
        thread_ref: string;
      }
    ).thread_ref;
    const id = await x.receiveReply(eml("plain-interested").replaceAll("<THREAD_REF>", thread));
    await x.replies.replies.classify(x.h.actor("operator"), id, { category: "interested" });
    const events = x.count("engagement_event");

    x.h.advance(89 * 86_400_000);
    expect(x.replies.retention.run()).toEqual({ webhookBodies: 0, replyBodies: 0 });
    expect(x.count("inbound_reply", "new_text IS NOT NULL")).toBe(1);

    x.h.advance(2 * 86_400_000);
    const r = x.replies.retention.run();
    expect(r.replyBodies).toBe(1);
    expect(r.webhookBodies).toBeGreaterThanOrEqual(1);
    expect(
      x.h.db.raw
        .prepare(
          "SELECT subject, from_address, new_text, full_text, match_method, hold, body_removed_at IS NOT NULL AS removed FROM inbound_reply",
        )
        .get(),
    ).toEqual({
      subject: null,
      from_address: null,
      new_text: null,
      full_text: null,
      match_method: "thread",
      hold: "none",
      removed: 1,
    });
    expect(x.count("webhook_event", "raw_body IS NOT NULL OR raw_headers_json IS NOT NULL")).toBe(
      0,
    );
    expect(x.count("webhook_event", "body_removed_at IS NULL")).toBe(0);
    expect(x.count("reply_analysis")).toBe(1);
    expect(x.count("engagement_event")).toBe(events);
    // The reply still reads, without its text.
    expect(x.replies.replies.get(x.h.actor("operator"), id)).toMatchObject({
      newText: null,
      category: "interested",
    });
    const audit = x.h.db.raw
      .prepare("SELECT * FROM audit_event WHERE action = 'engagement.retention'")
      .all() as Record<string, unknown>[];
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain("Sam Pilot");
    expect(x.replies.retention.run()).toEqual({ webhookBodies: 0, replyBodies: 0 });
    expect(x.count("audit_event", "action = 'engagement.retention'")).toBe(1);
  });
});
