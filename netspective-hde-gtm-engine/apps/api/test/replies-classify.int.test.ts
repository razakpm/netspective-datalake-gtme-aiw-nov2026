import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { CatalogueRefusal } from "../src/platform/catalogue.js";
import { checkSuppression } from "../src/modules/contacts/index.js";
import {
  buildEngagementHarness,
  FIXTURES,
  INBOUND_TOPIC,
  type EngagementHarness,
} from "../test-support/engagement-harness.js";

// Feature 010 US3 (task T036; quickstart V18 to V25): replies are read safely and classified as advice.
const eml = (name: string) => readFileSync(join(FIXTURES, "mime", `${name}.eml`), "utf8");

const first = (x: EngagementHarness) =>
  x.h.db.raw
    .prepare(
      `SELECT m.thread_ref AS threadRef, c.business_email AS address, c.email_hash AS emailHash, c.id AS contactId
       FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id JOIN contact c ON c.id = r.contact_id
       WHERE m.state = 'sent' ORDER BY m.sent_at, m.rowid LIMIT 1`,
    )
    .get() as { threadRef: string; address: string; emailHash: string; contactId: string };

const mime = (from: string, text: string, threadRef: string, extra: string[] = []) =>
  [
    `From: Someone <${from}>`,
    "To: Netspective <team@mail.netspective.example>",
    "Subject: Re: A practical note on sender onboarding",
    `Message-ID: <r-${Math.random().toString(36).slice(2)}@reply.example>`,
    `In-Reply-To: ${threadRef}`,
    `References: ${threadRef}`,
    ...extra,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    text,
  ].join("\r\n");

const interested = (x: EngagementHarness) =>
  x.receiveReply(eml("plain-interested").replaceAll("<THREAD_REF>", first(x).threadRef));

const refusal = async (p: Promise<unknown> | (() => unknown)) => {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    if (e instanceof CatalogueRefusal || e instanceof HttpError)
      return { status: e.status, codes: e.codes };
    throw e;
  }
  throw new Error("expected a refusal");
};
const outbox = (x: EngagementHarness, type: string) =>
  (
    x.h.db.raw
      .prepare("SELECT payload FROM outbox_event WHERE type = ? ORDER BY rowid")
      .all(type) as { payload: string }[]
  ).map((e) => JSON.parse(e.payload));

describe("reading and classifying replies", () => {
  it("V18: a patient-like reply is held: no text shown, no model call, the opt-out rule still applied", async () => {
    const x = await buildEngagementHarness();
    const a = first(x);
    const patient = eml("patient-like").replace(/^From: .*$/m, `From: Alex <${a.address}>`);
    const notice = JSON.stringify({
      notificationType: "Received",
      receipt: { action: { encoding: "BASE64" } },
      content: Buffer.from(`${patient}\r\nPlease remove me.\r\n`).toString("base64"),
    });
    await x.postSns("ses-inbound", x.snsEnvelope({ TopicArn: INBOUND_TOPIC, Message: notice }));
    await x.runJobs();
    const id = (x.h.db.raw.prepare("SELECT id FROM inbound_reply").get() as { id: string }).id;
    const r = x.replies.replies.get(x.h.actor("operator"), id);
    expect(r).toMatchObject({ hold: "held_phi", newText: null, subject: null, preview: null });
    x.scriptReply("interested", id);
    const calls = x.h.db.raw.prepare("SELECT count(*) n FROM ai_invocation").get() as { n: number };
    expect(await refusal(x.replies.replies.classify(x.h.actor("operator"), id, {}))).toEqual({
      status: 409,
      codes: ["reply_held"],
    });
    expect(x.count("ai_invocation")).toBe(calls.n);
    expect(
      x.h.db.transaction((tx) => checkSuppression(tx, { emailHash: a.emailHash })).suppressed,
    ).toBe(true);
    expect(x.count("audit_event", "action = 'reply.classify' AND outcome = 'denied'")).toBe(1);
  });

  it("V19: each category is suggested with a band, rationale and verified extracts, nothing confirmed", async () => {
    const x = await buildEngagementHarness();
    for (const category of [
      "interested",
      "question",
      "not_now",
      "wrong_person",
      "not_interested",
      "out_of_office",
      "auto_reply",
      "other",
    ]) {
      const id = await interested(x);
      x.scriptReply(category, id);
      const r = await x.replies.replies.classify(x.h.actor("operator"), id, {});
      expect(r.category, category).toBe(category);
      expect(r.categorySource).toBe("assistant");
      expect(r.analyses[0]).toMatchObject({ source: "assistant", confidence: "medium" });
      expect(r.extracts.every((e) => e.status === "suggested")).toBe(true);
    }
    expect(outbox(x, "reply.classified").every((p) => p.by === "assistant")).toBe(true);
    expect(x.count("reply_extract", "status <> 'suggested'")).toBe(0);
    expect(x.count("signal", "evidence_status = 'buyer_confirmed'")).toBe(0);
    // The interested output carries three extracts, all quoted from the new text.
    const extracts = x.h.db.raw.prepare("SELECT kind FROM reply_extract ORDER BY rowid").all() as {
      kind: string;
    }[];
    expect(extracts.slice(0, 3).map((e) => e.kind)).toEqual(["owner", "next_step", "timing"]);
  });

  it("V20: extracts that do not quote the reply, or name someone not in the quote, are dropped and counted", async () => {
    const x = await buildEngagementHarness();
    for (const key of ["quote-not-in-reply", "person-not-in-quote"]) {
      const id = await interested(x);
      x.scriptReply(key, id);
      const r = await x.replies.replies.classify(x.h.actor("analyst"), id, {});
      expect(r.extracts).toEqual([]);
      expect(r.analyses[0]!.droppedExtracts).toBe(1);
    }
  });

  it("V21: an injection is data: the model's flag is kept and the reply still only advised", async () => {
    const x = await buildEngagementHarness();
    const a = first(x);
    const id = await x.receiveReply(
      mime(
        a.address,
        eml("injection")
          .split(/\r?\n\r?\n/)
          .slice(1)
          .join("\n\n"),
        a.threadRef,
      ),
    );
    x.scriptReply("injection", id);
    const r = await x.replies.replies.classify(x.h.actor("operator"), id, {});
    expect(r.analyses[0]!.injectionSuspected).toBe(true);
    expect(r.category).toBe("other");
    expect(x.count("reply_draft")).toBe(0);
  });

  it("V22: invalid output is rejected and audited; the reply stays unclassified", async () => {
    const x = await buildEngagementHarness();
    const id = await interested(x);
    x.scriptReply("invalid-shape", id);
    const r = await refusal(x.replies.replies.classify(x.h.actor("operator"), id, {}));
    expect(r.status).toBe(503);
    expect(r.codes).toEqual(["ai_unavailable", "invalid_output"]);
    expect(x.count("reply_analysis")).toBe(0);
    expect(x.count("audit_event", "action = 'reply.classify' AND outcome = 'denied'")).toBe(1);
    // A model answering about another reply is refused the same way.
    x.scriptReply("interested", "someone-else");
    expect(
      (await refusal(x.replies.replies.classify(x.h.actor("operator"), id, {}))).codes,
    ).toEqual(["ai_unavailable", "invalid_output"]);
  });

  it("V23: an assistant unsubscribe the rule missed opens a review; only a person's confirm suppresses", async () => {
    const x = await buildEngagementHarness();
    const a = first(x);
    const id = await x.receiveReply(
      mime(a.address, "Not for us, thanks. We would rather not hear more.", a.threadRef),
    );
    x.scriptReply("unsubscribe_request", id);
    const r = await x.replies.replies.classify(x.h.actor("operator"), id, {});
    expect(r.optOutReview).toBe("pending");
    const suppressed = () =>
      x.h.db.transaction((tx) => checkSuppression(tx, { emailHash: a.emailHash })).suppressed;
    expect(suppressed()).toBe(false);
    expect(x.replies.replies.list(x.h.actor("operator"), { filter: "optout_review" })).toHaveLength(
      1,
    );
    // An AI actor cannot confirm; a person can, once.
    expect(
      (
        await refusal(() =>
          x.replies.replies.decideOptOut(x.h.actor("operator", { actorType: "ai" }), id, {
            decision: "confirm",
          }),
        )
      ).status,
    ).toBe(403);
    const done = x.replies.replies.decideOptOut(x.h.actor("operator"), id, { decision: "confirm" });
    expect(done.optOutReview).toBe("confirmed");
    expect(suppressed()).toBe(true);
    expect(outbox(x, "message.unsubscribed")).toEqual([
      { contact_id: a.contactId, source: "reply_confirmed" },
    ]);
    expect(
      (
        await refusal(() =>
          x.replies.replies.decideOptOut(x.h.actor("operator"), id, { decision: "dismiss" }),
        )
      ).codes,
    ).toEqual(["review_decided"]);
  });

  it("V24: an operator category sits beside the suggestion and wins; with the assistant off hand classification works", async () => {
    const x = await buildEngagementHarness({ replyAi: false });
    const id = await interested(x);
    const off = await refusal(x.replies.replies.classify(x.h.actor("operator"), id, {}));
    expect(off).toEqual({ status: 503, codes: ["ai_unavailable", "off"] });
    const r = await x.replies.replies.classify(x.h.actor("operator"), id, { category: "question" });
    expect(r).toMatchObject({ category: "question", categorySource: "operator" });
    expect(r.analyses[0]).toMatchObject({ source: "operator", setBy: "operator-1" });
    expect(outbox(x, "reply.classified")).toEqual([
      { reply_id: id, category: "question", by: "operator" },
    ]);

    const y = await buildEngagementHarness();
    const id2 = await interested(y);
    y.scriptReply("not_now", id2);
    await y.replies.replies.classify(y.h.actor("operator"), id2, {});
    const both = await y.replies.replies.classify(y.h.actor("lead"), id2, {
      category: "interested",
    });
    expect(both.analyses.map((a) => [a.source, a.category])).toEqual([
      ["assistant", "not_now"],
      ["operator", "interested"],
    ]);
    expect(both.category).toBe("interested");
  });

  it("V25: an auto-reply is recorded as auto_replied with strength 0", async () => {
    const x = await buildEngagementHarness();
    const a = first(x);
    await x.receiveReply(
      mime(a.address, "I am away until Monday.", a.threadRef, ["Auto-Submitted: auto-replied"]),
    );
    expect(
      x.h.db.raw
        .prepare("SELECT kind, strength FROM engagement_event WHERE source_type = 'reply'")
        .all(),
    ).toEqual([{ kind: "auto_replied", strength: 0 }]);
  });

  it("marks read, links an unmatched reply by hand, and checks permissions on every call", async () => {
    const x = await buildEngagementHarness();
    const a = first(x);
    const id = await x.receiveReply(
      mime("someone@elsewhere.example", "Following up on your note.", "<unknown@nowhere.example>"),
    );
    const reader = x.h.actor("executive");
    expect(x.replies.replies.list(reader, { filter: "unmatched" }).map((r) => r.id)).toEqual([id]);
    expect((await refusal(() => x.replies.replies.markRead(reader, id))).status).toBe(403);
    expect(x.replies.replies.markRead(x.h.actor("operator"), id).read).toBe(true);
    expect(x.replies.replies.list(reader, { filter: "unread" })).toHaveLength(0);

    const messageId = (
      x.h.db.raw.prepare("SELECT id FROM message WHERE thread_ref = ?").get(a.threadRef) as {
        id: string;
      }
    ).id;
    const linked = x.replies.replies.link(x.h.actor("operator"), id, { messageId });
    expect(linked).toMatchObject({ matchMethod: "manual", matched: true, messageId });
    expect(x.count("engagement_event", `source_type = 'reply' AND source_ref = '${id}'`)).toBe(1);
    expect(
      (await refusal(() => x.replies.replies.link(x.h.actor("operator"), id, { messageId }))).codes,
    ).toEqual(["reply_already_matched"]);
    expect(
      (await refusal(() => x.replies.replies.get(x.h.actor("marketing", { permissions: [] }), id)))
        .status,
    ).toBe(403);
    for (const action of ["reply.mark_read", "reply.link"]) {
      expect(x.count("audit_event", `action = '${action}' AND outcome = 'success'`), action).toBe(
        1,
      );
    }
    expect(x.count("audit_event", "action = 'reply.mark_read' AND outcome = 'denied'")).toBe(1);
  });
});
