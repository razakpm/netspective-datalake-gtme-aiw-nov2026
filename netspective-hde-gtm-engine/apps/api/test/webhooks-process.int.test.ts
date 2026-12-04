import { describe, expect, it } from "vitest";
import { checkSuppression } from "../src/modules/contacts/index.js";
import {
  buildEngagementHarness,
  type EngagementHarness,
} from "../test-support/engagement-harness.js";

// Feature 010 US1 (task T022; quickstart V8 to V10): normalisation, opt-outs through feature 009's path,
// unmatched events and idempotent processing.
const alexSuppressed = (x: EngagementHarness) =>
  x.h.db.transaction((tx) =>
    checkSuppression(tx, { contactId: x.ids["alex"]!.id, emailHash: x.ids["alex"]!.emailHash }),
  ).suppressed;
const events = (x: EngagementHarness, type: string) =>
  (
    x.h.db.raw
      .prepare("SELECT payload FROM outbox_event WHERE type = ? ORDER BY rowid")
      .all(type) as { payload: string }[]
  ).map((e) => JSON.parse(e.payload));

describe("processing provider events", () => {
  it("V1: a delivery marks the message delivered and records one engagement event, in the first worker run", async () => {
    const x = await buildEngagementHarness();
    await x.postSns("ses-events", x.snsEnvelope({ Message: x.sesEvent("delivery") }));
    await x.runJobs();
    // The SES source uses provider "ses"; the campaign was sent through the fake, so this one is unmatched.
    expect(x.h.db.raw.prepare("SELECT processing FROM webhook_event").get()).toEqual({
      processing: "unmatched",
    });
    await x.postHmac("fake-events", x.sesEvent("delivery"));
    await x.runJobs();
    expect(x.count("delivery_event", "kind = 'delivered'")).toBe(1);
    const g = x.h.db.raw
      .prepare(
        "SELECT account_id, contact_id, kind, category, strength, source_type FROM engagement_event",
      )
      .all();
    expect(g).toEqual([
      {
        account_id: "acc-northvale",
        contact_id: x.ids["alex"]!.id,
        kind: "delivered",
        category: "internal_delivery_capacity",
        strength: 0,
        source_type: "webhook",
      },
    ]);
    expect(events(x, "engagement.recorded")).toHaveLength(1);
  });

  it("V8: a complaint, a hard bounce and a provider unsubscribe suppress at once, with message.unsubscribed `provider`", async () => {
    for (const file of ["complaint", "bounce-permanent", "subscription"]) {
      const x = await buildEngagementHarness();
      expect(alexSuppressed(x)).toBe(false);
      await x.postHmac("fake-events", x.sesEvent(file));
      await x.runJobs();
      expect(alexSuppressed(x), file).toBe(true);
      expect(events(x, "message.unsubscribed").at(-1)).toEqual({
        contact_id: x.ids["alex"]!.id,
        source: "provider",
      });
      // Every contact sharing the address is covered by the hash suppression.
      expect(x.count("suppression_record", `email_hash = '${x.ids["alex"]!.emailHash}'`)).toBe(1);
    }
  });

  it("V8: a later campaign message to a suppressed address is skipped at send", async () => {
    const x = await buildEngagementHarness();
    await x.postHmac("fake-events", x.sesEvent("complaint"));
    await x.runJobs();
    const elig = x.h.db.transaction((tx) =>
      checkSuppression(tx, { emailHash: x.ids["alex"]!.emailHash }),
    );
    expect(elig.suppressed).toBe(true);
  });

  it("V9: a soft bounce and a delivery delay suppress nothing", async () => {
    const x = await buildEngagementHarness();
    await x.postHmac("fake-events", x.sesEvent("bounce-transient"));
    await x.postHmac("fake-events", x.sesEvent("delivery-delay"));
    await x.runJobs();
    expect(alexSuppressed(x)).toBe(false);
    expect(x.count("delivery_event")).toBe(2);
  });

  it("V10: an event before its send record is unmatched with no effect, then processed by the rematch tick", async () => {
    const x = await buildEngagementHarness();
    await x.postHmac("fake-events", x.sesEvent("complaint", "fake-msg-99"));
    await x.runJobs();
    expect(x.h.db.raw.prepare("SELECT processing, kind FROM webhook_event").get()).toEqual({
      processing: "unmatched",
      kind: "complained",
    });
    expect(x.count("engagement_event")).toBe(0);
    x.h.db.raw
      .prepare(
        "UPDATE message SET provider_message_id = 'fake-msg-99' WHERE provider_message_id = 'fake-msg-1'",
      )
      .run();
    expect(x.replies.processor.rematch()).toBe(1);
    expect(x.h.db.raw.prepare("SELECT processing FROM webhook_event").get()).toEqual({
      processing: "processed",
    });
    expect(alexSuppressed(x)).toBe(true);
  });

  it("processes an event once, however many times its job runs; opens and clicks are engagement only", async () => {
    const x = await buildEngagementHarness();
    await x.postHmac("fake-events", x.sesEvent("open"));
    await x.postHmac("fake-events", x.sesEvent("click"));
    await x.runJobs();
    const id = (
      x.h.db.raw.prepare("SELECT id FROM webhook_event ORDER BY rowid LIMIT 1").get() as {
        id: string;
      }
    ).id;
    expect(x.replies.processor.process(id)).toBe("skipped");
    expect(
      x.h.db.raw
        .prepare("SELECT kind, strength, reliable FROM engagement_event ORDER BY kind")
        .all(),
    ).toEqual([
      { kind: "clicked", strength: 10, reliable: 1 },
      { kind: "opened", strength: 2, reliable: 0 },
    ]);
    expect(x.count("delivery_event")).toBe(0);
    expect(x.count("audit_event", "action = 'webhook.process'")).toBe(2);
  });

  it("marks an unknown event type ignored", async () => {
    const x = await buildEngagementHarness();
    await x.postHmac("fake-events", x.sesEvent("unknown"));
    await x.runJobs();
    expect(x.h.db.raw.prepare("SELECT processing FROM webhook_event").get()).toEqual({
      processing: "ignored",
    });
  });
});
