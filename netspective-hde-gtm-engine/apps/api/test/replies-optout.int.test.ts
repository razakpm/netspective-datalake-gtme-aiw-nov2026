import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSuppression } from "../src/modules/contacts/index.js";
import {
  buildEngagementHarness,
  FIXTURES,
  INBOUND_TOPIC,
  type EngagementHarness,
} from "../test-support/engagement-harness.js";

// Feature 010 US2 (task T031; quickstart V13 to V17): inbound replies are stored and matched, and the fixed
// opt-out rule suppresses the sender's address with the assistant off. Synthetic data only.
const corpus = JSON.parse(readFileSync(join(FIXTURES, "unsubscribe-corpus.json"), "utf8")) as {
  positive: string[];
  negative: string[];
};
const eml = (name: string) => readFileSync(join(FIXTURES, "mime", `${name}.eml`), "utf8");

interface Sent {
  messageId: string;
  threadRef: string;
  address: string;
  contactId: string;
  emailHash: string;
}
const sentMessages = (x: EngagementHarness): Sent[] =>
  x.h.db.raw
    .prepare(
      `SELECT m.id AS messageId, m.thread_ref AS threadRef, c.business_email AS address, c.id AS contactId,
         c.email_hash AS emailHash
       FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       JOIN contact c ON c.id = r.contact_id WHERE m.state = 'sent' ORDER BY m.sent_at, m.rowid`,
    )
    .all() as unknown as Sent[];

const mime = (o: {
  from: string;
  text: string;
  inReplyTo?: string;
  subject?: string;
  extra?: string;
}) =>
  [
    `From: Someone <${o.from}>`,
    "To: Netspective <team@mail.netspective.example>",
    `Subject: ${o.subject ?? "Re: A practical note on sender onboarding"}`,
    `Message-ID: <r-${Math.random().toString(36).slice(2)}@reply.example>`,
    ...(o.inReplyTo ? [`In-Reply-To: ${o.inReplyTo}`, `References: ${o.inReplyTo}`] : []),
    ...(o.extra ? [o.extra] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    o.text,
  ].join("\r\n");

const suppressed = (x: EngagementHarness, emailHash: string) =>
  x.h.db.transaction((tx) => checkSuppression(tx, { emailHash })).suppressed;
const replies = (x: EngagementHarness) =>
  x.h.db.raw
    .prepare(
      "SELECT match_method, message_id, hold, unsubscribe_rule, from_other_address, new_text, subject FROM inbound_reply ORDER BY rowid",
    )
    .all() as Record<string, unknown>[];
const outbox = (x: EngagementHarness, type: string) =>
  (
    x.h.db.raw
      .prepare("SELECT payload FROM outbox_event WHERE type = ? ORDER BY rowid")
      .all(type) as { payload: string }[]
  ).map((e) => JSON.parse(e.payload));

describe("inbound replies and the opt-out rule", () => {
  it("V13: a reply is stored and matched by thread, by address, or kept unmatched", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a, b] = sentMessages(x);
    await x.postHmac(
      "fake-inbound",
      eml("plain-interested").replaceAll("<THREAD_REF>", a!.threadRef),
    );
    await x.postHmac(
      "fake-inbound",
      mime({ from: b!.address, text: "Who owns this on your side?" }),
    );
    await x.postHmac("fake-inbound", mime({ from: "nobody@elsewhere.example", text: "Hello?" }));
    await x.runJobs();
    const r = replies(x);
    expect(r.map((y) => [y["match_method"], y["message_id"]])).toEqual([
      ["thread", a!.messageId],
      ["address", b!.messageId],
      ["none", null],
    ]);
    expect(r[0]!["new_text"]).toContain("Could we book a session next month?");
    expect(r[0]!["new_text"]).not.toContain("Unsubscribe");
    expect(x.count("webhook_event", "processing = 'processed' AND kind = 'replied'")).toBe(3);
    // One message.replied per reply, identifiers only; engagement only for matched replies.
    expect(outbox(x, "message.replied")).toHaveLength(3);
    expect(x.count("engagement_event", "kind = 'replied' AND source_type = 'reply'")).toBe(2);
    // Processing again changes nothing.
    const ids = x.h.db.raw.prepare("SELECT id FROM webhook_event").all() as { id: string }[];
    for (const { id } of ids) x.replies.processor.process(id);
    expect(x.count("inbound_reply")).toBe(3);
    expect(suppressed(x, a!.emailHash)).toBe(false);
  });

  it("V14: with the assistant off, every positive corpus line suppresses the sender, by rule, audited", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a] = sentMessages(x);
    const optOutAudits = x.count("audit_event", "action = 'contact.opt_out'");
    for (const text of corpus.positive) {
      await x.postHmac("fake-inbound", mime({ from: a!.address, text, inReplyTo: a!.threadRef }));
    }
    await x.runJobs();
    expect(x.count("inbound_reply", "unsubscribe_rule = 'matched'")).toBe(corpus.positive.length);
    expect(suppressed(x, a!.emailHash)).toBe(true);
    expect(x.count("email_optout", `source = 'reply' AND contact_id = '${a!.contactId}'`)).toBe(1);
    expect(outbox(x, "message.unsubscribed")).toEqual([
      { contact_id: a!.contactId, source: "reply_rule" },
    ]);
    expect(x.count("audit_event", "action = 'contact.opt_out'")).toBe(optOutAudits + 1);
    expect(x.count("audit_event", "action = 'reply.receive'")).toBe(corpus.positive.length);
  });

  it("V14: the opt-out arrives over SES receiving too (Base64 MIME in an SNS notification)", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a] = sentMessages(x);
    const content = Buffer.from(
      eml("quoted-printable").replace(/^From: .*$/m, `From: Alex <${a!.address}>`),
    ).toString("base64");
    const notice = JSON.stringify({
      notificationType: "Received",
      receipt: { action: { type: "SNS", encoding: "BASE64" } },
      content,
    });
    const r = await x.postSns(
      "ses-inbound",
      x.snsEnvelope({ TopicArn: INBOUND_TOPIC, Message: notice }),
    );
    expect(r.status).toBe(200);
    await x.runJobs();
    expect(replies(x)[0]).toMatchObject({ match_method: "address", unsubscribe_rule: "matched" });
    expect(suppressed(x, a!.emailHash)).toBe(true);
  });

  it("V15: the negative corpus and a reply quoting our footer suppress nothing", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a] = sentMessages(x);
    for (const text of corpus.negative) {
      await x.postHmac("fake-inbound", mime({ from: a!.address, text, inReplyTo: a!.threadRef }));
    }
    await x.postHmac(
      "fake-inbound",
      eml("plain-interested").replaceAll("<THREAD_REF>", a!.threadRef),
    );
    await x.runJobs();
    expect(x.count("inbound_reply")).toBe(corpus.negative.length + 1);
    expect(x.count("inbound_reply", "unsubscribe_rule = 'matched'")).toBe(0);
    expect(suppressed(x, a!.emailHash)).toBe(false);
    expect(x.count("email_optout", "source = 'reply'")).toBe(0);
  });

  it("V16: a reply from another address suppresses that address only", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a] = sentMessages(x);
    await x.postHmac(
      "fake-inbound",
      eml("forwarded-other-address").replaceAll("<THREAD_REF>", a!.threadRef),
    );
    await x.runJobs();
    expect(replies(x)[0]).toMatchObject({
      match_method: "thread",
      from_other_address: 1,
      unsubscribe_rule: "matched",
    });
    expect(suppressed(x, a!.emailHash)).toBe(false);
    const other = x.h.db.raw.prepare("SELECT from_hash FROM inbound_reply").get() as {
      from_hash: string;
    };
    expect(suppressed(x, other.from_hash)).toBe(true);
    // Not a contact: the opt-out is kept on the address alone and announces no contact event.
    expect(x.count("email_optout", "contact_id IS NULL AND source = 'reply'")).toBe(1);
    expect(outbox(x, "message.unsubscribed")).toEqual([]);
  });

  it("V17: an oversized reply is kept without text, and an opt-out in its readable part still suppresses", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a, b] = sentMessages(x);
    const pad = "\r\n" + "Long history line.\r\n".repeat(5_000);
    const big = mime({
      from: a!.address,
      text: "Please remove me." + pad,
      inReplyTo: a!.threadRef,
    });
    expect(Buffer.byteLength(big)).toBeGreaterThan(65_536);
    expect((await x.postHmac("fake-inbound", big, { deliveryId: "big-1" })).status).toBe(200);
    // A copy is a duplicate; a forged oversized delivery is refused and keeps nothing.
    expect((await x.postHmac("fake-inbound", big, { deliveryId: "big-1" })).body).toEqual({
      status: "duplicate",
    });
    expect(
      (await x.postHmac("fake-inbound", big, { deliveryId: "big-2", secret: "z".repeat(40) }))
        .status,
    ).toBe(401);
    const quiet = mime({ from: b!.address, text: "Thanks." + pad, inReplyTo: b!.threadRef });
    expect((await x.postHmac("fake-inbound", quiet)).status).toBe(200);
    await x.runJobs();
    expect(replies(x)).toEqual([
      expect.objectContaining({
        hold: "oversized",
        new_text: null,
        subject: null,
        unsubscribe_rule: "matched",
      }),
      expect.objectContaining({
        hold: "oversized",
        new_text: null,
        unsubscribe_rule: "not_matched",
      }),
    ]);
    expect(suppressed(x, a!.emailHash)).toBe(true);
    expect(suppressed(x, b!.emailHash)).toBe(false);
    expect(
      x.h.db.raw.prepare("SELECT DISTINCT verification, raw_body FROM webhook_event").all(),
    ).toEqual([{ verification: "oversized", raw_body: null }]);
    expect(outbox(x, "message.replied")).toHaveLength(2);
  });

  it("refuses a readable patient-like delivery at intake, and holds one that was encoded, opt-out still applied", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const [a] = sentMessages(x);
    const patient = eml("patient-like").replace(/^From: .*$/m, `From: Alex <${a!.address}>`);
    // Plain text: the intake check sees it and keeps metadata only.
    expect((await x.postHmac("fake-inbound", patient)).status).toBe(422);
    expect(x.count("webhook_event", "verification = 'blocked_phi'")).toBe(1);
    // Base64 inside SNS: intake cannot read it, so the reply is held with no readable text.
    const notice = JSON.stringify({
      notificationType: "Received",
      receipt: { action: { type: "SNS", encoding: "BASE64" } },
      content: Buffer.from(`${patient}\r\nPlease remove me.\r\n`).toString("base64"),
    });
    await x.postSns("ses-inbound", x.snsEnvelope({ TopicArn: INBOUND_TOPIC, Message: notice }));
    await x.runJobs();
    expect(replies(x)).toEqual([
      expect.objectContaining({
        hold: "held_phi",
        new_text: null,
        subject: null,
        unsubscribe_rule: "matched",
      }),
    ]);
    expect(suppressed(x, a!.emailHash)).toBe(true);
    const stored = x.h.db.raw
      .prepare("SELECT full_text, from_address FROM inbound_reply")
      .get() as {
      full_text: string | null;
    };
    expect(stored.full_text).toBeNull();
    expect(x.count("webhook_event", "raw_body IS NOT NULL AND kind = 'replied'")).toBe(0);
  });
});
