import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hmacSignature } from "@gtm/domain";
import {
  buildEngagementHarness,
  FIXTURES,
  PREVIOUS,
  SECRET,
} from "../test-support/engagement-harness.js";

// Feature 010 US1 (task T021; quickstart V1 to V7, V11, V12): the intake order, verification, raw-first
// storage and single processing.
const sub = () => readFileSync(join(FIXTURES, "sns", "subscription-confirmation.json"), "utf8");

describe("webhook intake", () => {
  it("V1, V2: stores accepted HMAC and SNS deliveries raw with `verified` and one processing job each", async () => {
    const x = await buildEngagementHarness();
    const body = x.sesEvent("delivery");
    expect(await x.postHmac("fake-events", body, { deliveryId: "d-1" })).toEqual({
      status: 200,
      body: { status: "accepted" },
    });
    expect(
      await x.postSns("ses-events", x.snsEnvelope({ Message: body, MessageId: "sns-1" })),
    ).toEqual({ status: 200, body: { status: "accepted" } });
    const rows = x.h.db.raw
      .prepare(
        "SELECT delivery_id, verification, processing, raw_body FROM webhook_event ORDER BY rowid",
      )
      .all() as {
      delivery_id: string;
      verification: string;
      processing: string;
      raw_body: string;
    }[];
    expect(rows.map((r) => [r.delivery_id, r.verification, r.processing])).toEqual([
      ["d-1", "verified", "pending"],
      ["sns-1", "verified", "pending"],
    ]);
    expect(rows[0]!.raw_body).toBe(body);
    expect(x.count("job", "queue = 'webhooks.process'")).toBe(2);
  });

  it("V3, V4: refuses a wrong signature, altered SNS text, an off-list certificate, version 1 and stale or future times", async () => {
    const x = await buildEngagementHarness();
    const suppressedBefore = x.count("suppression_record");
    const body = x.sesEvent("complaint");
    const now = String(Math.floor(x.h.now().getTime() / 1000));
    const cases = [
      await x.postHmac("fake-events", body, { secret: "x".repeat(40) }),
      await x.postHmac("fake-events", body, { signature: null }),
      await x.postHmac("fake-events", body, {
        timestamp: String(Number(now) - 301),
        signature: hmacSignature(SECRET, String(Number(now) - 301), body),
      }),
      await x.postHmac("fake-events", body, {
        timestamp: String(Number(now) + 301),
        signature: hmacSignature(SECRET, String(Number(now) + 301), body),
      }),
      await x.postSns("ses-events", {
        ...x.snsEnvelope({ Message: body }),
        Message: x.sesEvent("delivery"),
      }),
      await x.postSns(
        "ses-events",
        x.snsEnvelope({ Message: body, SigningCertURL: "https://evil.example/cert.pem" }),
      ),
      await x.postSns("ses-events", x.snsEnvelope({ Message: body, SignatureVersion: "1" })),
      await x.postSns(
        "ses-events",
        x.snsEnvelope({ Message: body, Timestamp: "2026-12-03T07:00:00.000Z" }),
      ),
      await x.postSns(
        "ses-events",
        x.snsEnvelope({ Message: body, TopicArn: "arn:aws:sns:us-east-1:000000000000:other" }),
      ),
    ];
    expect(cases.map((c) => [c.status, (c.body as { codes: string[] }).codes?.[0]])).toEqual([
      [401, "signature_invalid"],
      [401, "signature_missing"],
      [401, "timestamp_outside_window"],
      [401, "timestamp_outside_window"],
      [401, "signature_invalid"],
      [401, "certificate_url_not_allowed"],
      [401, "signature_version_refused"],
      [401, "timestamp_outside_window"],
      [401, "topic_not_allowed"],
    ]);
    expect(x.certificates.calls.every((u) => u.startsWith("https://sns."))).toBe(true);
    expect(x.count("webhook_event", "verification = 'failed' AND processing = 'ignored'")).toBe(9);
    expect(x.count("webhook_event", "raw_body IS NOT NULL AND verification = 'failed'")).toBe(9);
    expect(x.count("job", "queue = 'webhooks.process'")).toBe(0);
    expect(x.count("audit_event", "action = 'webhook.receive' AND outcome = 'denied'")).toBe(9);
    expect(x.count("suppression_record")).toBe(suppressedBefore);
  });

  it("V5: three copies, two at once, give one stored delivery and a duplicate count of two", async () => {
    const x = await buildEngagementHarness();
    const body = x.sesEvent("delivery");
    const results = await Promise.all([
      x.postHmac("fake-events", body, { deliveryId: "same" }),
      x.postHmac("fake-events", body, { deliveryId: "same" }),
    ]);
    results.push(await x.postHmac("fake-events", body, { deliveryId: "same" }));
    expect(results.map((r) => (r.body as { status: string }).status).sort()).toEqual([
      "accepted",
      "duplicate",
      "duplicate",
    ]);
    expect(
      x.h.db.raw
        .prepare("SELECT duplicate_count FROM webhook_event WHERE delivery_id = 'same'")
        .get(),
    ).toEqual({ duplicate_count: 2 });
    expect(x.count("job", "queue = 'webhooks.process'")).toBe(1);
    // A forged copy that fails verification does not take the genuine delivery's id.
    const forged = await x.postHmac("fake-events", body, {
      deliveryId: "later",
      secret: "z".repeat(40),
    });
    expect(forged.status).toBe(401);
    expect(await x.postHmac("fake-events", body, { deliveryId: "later" })).toEqual({
      status: 200,
      body: { status: "accepted" },
    });
  });

  it("V6: a patient-like body is refused with metadata only and nothing processed", async () => {
    const x = await buildEngagementHarness();
    const r = await x.postHmac(
      "fake-events",
      '{"note":"Patient: Jordan Testcase, MRN: 00123456, admitted for observation."}',
    );
    expect(r).toMatchObject({ status: 422, body: { codes: ["phi_guard"] } });
    expect(
      x.h.db.raw
        .prepare("SELECT verification, raw_body, raw_headers_json FROM webhook_event")
        .all(),
    ).toEqual([{ verification: "blocked_phi", raw_body: null, raw_headers_json: null }]);
    expect(x.count("job", "queue = 'webhooks.process'")).toBe(0);
  });

  it("V7: an oversized body, an unknown or disabled source and a burst over the limit", async () => {
    const x = await buildEngagementHarness();
    expect(
      (await x.postHmac("fake-events", JSON.stringify({ pad: "x".repeat(70_000) }))).status,
    ).toBe(413);
    expect(x.h.db.raw.prepare("SELECT verification, raw_body FROM webhook_event").all()).toEqual([
      { verification: "oversized", raw_body: null },
    ]);
    expect((await x.postHmac("nowhere", "{}")).status).toBe(404);
    x.h.db.raw
      .prepare(
        "UPDATE webhook_source SET enabled = 0, sns_topic_arns_json = NULL WHERE key = 'ses-events'",
      )
      .run();
    expect((await x.postSns("ses-events", x.snsEnvelope({ Message: "{}" }))).status).toBe(404);
    expect(x.count("webhook_event")).toBe(1);
    const statuses: number[] = [];
    for (let i = 0; i < 52; i++)
      statuses.push((await x.postHmac("fake-events", x.sesEvent("delivery"))).status);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  });

  it("V11: the previous secret works until its deadline", async () => {
    const x = await buildEngagementHarness();
    expect(
      (await x.postHmac("fake-events", x.sesEvent("delivery"), { secret: PREVIOUS })).status,
    ).toBe(200);
    x.h.advance(2 * 86_400_000);
    expect(
      (await x.postHmac("fake-events", x.sesEvent("delivery"), { secret: PREVIOUS })).status,
    ).toBe(401);
  });

  it("V12: a subscription confirmation waits for an administrator; nothing is visited automatically", async () => {
    const x = await buildEngagementHarness();
    const raw = JSON.parse(sub()) as Record<string, string>;
    const env = x.snsEnvelope({
      Type: "SubscriptionConfirmation",
      Message: raw["Message"]!,
      SubscribeURL: raw["SubscribeURL"]!,
      Token: raw["Token"]!,
    });
    expect((await x.postSns("ses-events", env)).status).toBe(200);
    expect(x.certificates.visits).toEqual([]);
    const subs = x.replies.sources.subscriptions(x.h.admin());
    expect(subs).toEqual([
      expect.objectContaining({
        status: "pending",
        topicArn: "arn:aws:sns:us-east-1:000000000000:ses-events",
      }),
    ]);
    await expect(
      x.replies.sources.decideSubscription(x.h.operator(), subs[0]!.id, { decision: "confirm" }),
    ).rejects.toThrow();
    const done = await x.replies.sources.decideSubscription(x.h.admin(), subs[0]!.id, {
      decision: "confirm",
    });
    expect(done.status).toBe("confirmed");
    expect(x.certificates.visits).toHaveLength(1);
    expect(x.count("job", "queue = 'webhooks.process'")).toBe(0);
  });
});
