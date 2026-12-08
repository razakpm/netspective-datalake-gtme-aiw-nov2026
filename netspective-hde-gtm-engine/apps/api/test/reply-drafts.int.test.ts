import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { CatalogueRefusal } from "../src/platform/catalogue.js";
import { applyOptOut } from "../src/modules/contacts/index.js";
import {
  buildEngagementHarness,
  FIXTURES,
  type EngagementHarness,
} from "../test-support/engagement-harness.js";

// Feature 010 US5 (task T047; quickstart V28 to V34): no reply leaves without a person's approval of its exact
// text, and it goes once, in the thread, to a contact who may still be contacted. Synthetic data only.
const eml = (name: string) => readFileSync(join(FIXTURES, "mime", `${name}.eml`), "utf8");

const sentRef = (x: EngagementHarness) =>
  x.h.db.raw
    .prepare(
      `SELECT m.thread_ref AS threadRef, m.subject, c.id AS contactId, c.email_hash AS emailHash,
         c.business_email AS address
       FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       JOIN contact c ON c.id = r.contact_id WHERE m.state = 'sent' ORDER BY m.sent_at, m.rowid LIMIT 1`,
    )
    .get() as {
    threadRef: string;
    subject: string;
    contactId: string;
    emailHash: string;
    address: string;
  };

async function classified(x: EngagementHarness, category = "interested") {
  const id = await x.receiveReply(
    eml("plain-interested").replaceAll("<THREAD_REF>", sentRef(x).threadRef),
  );
  await x.replies.replies.classify(x.h.actor("operator"), id, { category });
  return id;
}
const HAND = [
  { id: "s1", kind: "substantive", text: "Rejection review is where sender onboarding slows." },
  { id: "s2", kind: "cta", text: "Would a working session next month help?" },
];
const refusal = async (p: Promise<unknown> | (() => unknown)) => {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    if (e instanceof HttpError || e instanceof CatalogueRefusal)
      return { status: e.status, codes: e.codes };
    throw e;
  }
  throw new Error("expected a refusal");
};
const outbox = (x: EngagementHarness, type: string) =>
  (
    x.h.db.raw.prepare("SELECT payload FROM outbox_event WHERE type = ?").all(type) as {
      payload: string;
    }[]
  ).map((e) => JSON.parse(e.payload));

describe("reply drafts", () => {
  it("013: the awaiting_approval filter lists replies whose draft has not been approved", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    expect(
      x.replies.replies.list(x.h.actor("operator"), { filter: "awaiting_approval" }),
    ).toHaveLength(0);
    await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
    const rows = x.replies.replies.list(x.h.actor("operator"), { filter: "awaiting_approval" });
    expect(rows.map((r: { id: string }) => r.id)).toEqual([id]);
  });

  it("V28: drafts are offered only for matched, readable replies in four categories", async () => {
    const x = await buildEngagementHarness();
    for (const category of [
      "not_interested",
      "unsubscribe_request",
      "out_of_office",
      "auto_reply",
      "other",
    ]) {
      const id = await classified(x, category);
      expect(
        (await refusal(x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND })))
          .codes,
        category,
      ).toEqual(["draft_not_allowed"]);
    }
    const unclassified = await x.receiveReply(
      eml("plain-interested").replaceAll("<THREAD_REF>", sentRef(x).threadRef),
    );
    expect(
      (await refusal(x.replies.drafts.create(x.h.actor("operator"), unclassified, {}))).codes,
    ).toEqual(["draft_not_allowed"]);
    const unmatched = await x.receiveReply(
      eml("plain-interested")
        .replaceAll("<THREAD_REF>", "<nowhere@x.example>")
        .replace(/^From: .*$/m, "From: a@elsewhere.example"),
    );
    await x.replies.replies.classify(x.h.actor("operator"), unmatched, { category: "question" });
    expect(
      (
        await refusal(
          x.replies.drafts.create(x.h.actor("operator"), unmatched, { statements: HAND }),
        )
      ).codes,
    ).toEqual(["draft_not_allowed"]);
    for (const category of ["interested", "question", "not_now", "wrong_person"]) {
      const id = await classified(x, category);
      const d = await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
      expect(d.state, category).toBe("draft");
    }
    expect(x.count("reply_draft")).toBe(4);
  });

  it("V29: an assistant draft keeps only facts equal to a supplied claim, and is checked", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const claimId = Object.values(x.h.claims())[0]!;
    x.scriptReply("draft-valid", id, claimId);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, {});
    expect(d.versions[0]!.source).toBe("assistant");
    // The scripted fact is the claim word for word: it is kept, linked to the claim.
    expect(d.versions[0]!.statements.map((s) => s.kind)).toEqual(["substantive", "fact", "cta"]);
    expect(d.versions[0]!.statements[1]).toMatchObject({ claimId });
    x.replies.drafts.cancel(x.h.actor("operator"), d.id);
    // Reworded, the same fact is dropped.
    const reworded = JSON.parse(JSON.stringify(x.h.llmRules[0]!.respond)) as {
      statements: { kind: string; text: string }[];
    };
    reworded.statements[1]!.text = "Onboarding always stalls at rejection review.";
    x.h.llmRules[0]!.respond = reworded;
    const d2 = await x.replies.drafts.create(x.h.actor("operator"), id, {});
    expect(d2.versions[0]!.statements.map((s) => s.kind)).toEqual(["substantive", "cta"]);
    expect(x.count("audit_event", "action = 'reply_draft.create' AND outcome = 'success'")).toBe(2);
    const off = await buildEngagementHarness({ replyAi: false });
    const id2 = await classified(off);
    expect(
      (await refusal(off.replies.drafts.create(off.h.actor("operator"), id2, {}))).codes,
    ).toEqual(["ai_unavailable", "off"]);
  });

  it("V30: a draft with a blocking finding cannot be approved", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, {
      statements: [
        {
          id: "s1",
          kind: "substantive",
          text: "Rejection review is where sender onboarding slows.",
        },
        { id: "s2", kind: "framing", text: "It costs $5,000 and we guarantee results." },
      ],
    });
    expect(d.state).toBe("blocked");
    expect(d.versions[0]!.findings.some((f) => f.severity === "blocking")).toBe(true);
    expect(
      (await refusal(() => x.replies.drafts.approve(x.h.actor("lead"), d.id, { versionNo: 1 })))
        .codes,
    ).toEqual(["blocking_findings"]);
  });

  it("V31: approval covers the exact version; an edit needs approval again; automated actors are refused", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
    expect(
      (await refusal(() => x.replies.drafts.approve(x.h.actor("operator"), d.id, { versionNo: 1 })))
        .status,
    ).toBe(403);
    expect(
      (
        await refusal(() =>
          x.replies.drafts.approve(x.h.actor("lead", { actorType: "ai" }), d.id, { versionNo: 1 }),
        )
      ).status,
    ).toBe(403);
    const approved = x.replies.drafts.approve(x.h.actor("marketing"), d.id, { versionNo: 1 });
    expect(approved).toMatchObject({ state: "approved", covered: true });
    const edited = x.replies.drafts.save(x.h.actor("operator"), d.id, {
      statements: [...HAND, { id: "s3", kind: "question", text: "Who else should join?" }],
      lockNo: approved.lockNo,
    });
    expect(edited).toMatchObject({ state: "draft", covered: false, currentVersionNo: 2 });
    expect((await refusal(x.replies.drafts.send(x.h.actor("marketing"), d.id))).codes).toEqual([
      "approval_required",
    ]);
    expect(
      (
        await refusal(() =>
          x.replies.drafts.save(x.h.actor("operator"), d.id, {
            statements: HAND,
            lockNo: approved.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["stale_version"]);
    expect(x.h.email.sent.filter((m) => m.subject.startsWith("Re:"))).toHaveLength(0);
  });

  it("V32: sending re-checks the contact and refuses an unsubscribed one, with the reason", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
    x.replies.drafts.approve(x.h.actor("lead"), d.id, { versionNo: 1 });
    const who = sentRef(x);
    x.h.db.transaction((tx) =>
      applyOptOut(
        tx,
        { contactId: who.contactId, emailHash: who.emailHash, kind: "unsubscribe", source: "link" },
        x.h.now,
      ),
    );
    const r = await refusal(x.replies.drafts.send(x.h.actor("lead"), d.id));
    expect(r.status).toBe(409);
    expect(r.codes).toEqual(["contact_not_contactable", "unsubscribed"]);
    expect(x.count("reply_send")).toBe(0);
  });

  it("V33: a send goes once, in the thread, with the footer and the unsubscribe headers", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
    x.replies.drafts.approve(x.h.actor("lead"), d.id, { versionNo: 1 });
    const before = x.h.email.sent.length;
    const [a, b] = await Promise.all([
      x.replies.drafts.send(x.h.actor("lead"), d.id),
      x.replies.drafts.send(x.h.actor("lead"), d.id),
    ]);
    expect([a.state, b.state]).toContain("sent");
    await x.replies.drafts.send(x.h.actor("lead"), d.id);
    const out = x.h.email.sent.slice(before);
    expect(out).toHaveLength(1);
    const ref = sentRef(x);
    expect(out[0]).toMatchObject({ to: ref.address, subject: `Re: ${ref.subject}` });
    expect(out[0]!.headers).toMatchObject({
      "In-Reply-To": "<reply-1@northvale-hie.example>",
      References: `${ref.threadRef} <reply-1@northvale-hie.example>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(out[0]!.text).toContain("Unsubscribe: ");
    expect(out[0]!.text).toContain("Rejection review is where sender onboarding slows.");
    expect(outbox(x, "reply.sent")).toEqual([{ reply_id: id, draft_id: d.id }]);
    expect(x.h.db.raw.prepare("SELECT outcome, attempt_no FROM reply_send").all()).toEqual([
      { outcome: "sent", attempt_no: 1 },
    ]);
    const audits = JSON.stringify(
      x.h.db.raw.prepare("SELECT * FROM audit_event WHERE action LIKE 'reply_draft.%'").all(),
    );
    expect(audits).not.toContain("Rejection review");
  });

  it("V34: a retryable error waits and retries once; an ambiguous one is unconfirmed and never retried", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("operator"), id, { statements: HAND });
    x.replies.drafts.approve(x.h.actor("lead"), d.id, { versionNo: 1 });
    x.h.email.failNext("throttled");
    const waiting = await x.replies.drafts.send(x.h.actor("lead"), d.id);
    expect(waiting.state).toBe("approved");
    expect(waiting.sends).toEqual([{ attemptNo: 1, outcome: "retryable", errorCode: "throttled" }]);
    x.h.advance(120_000);
    await x.runJobs();
    expect(x.replies.drafts.get(x.h.actor("executive"), d.id).state).toBe("sent");

    const id2 = await classified(x);
    const d2 = await x.replies.drafts.create(x.h.actor("operator"), id2, { statements: HAND });
    x.replies.drafts.approve(x.h.actor("lead"), d2.id, { versionNo: 1 });
    x.h.email.failNext("timeout");
    expect((await x.replies.drafts.send(x.h.actor("lead"), d2.id)).state).toBe("unconfirmed");
    const count = x.h.email.sent.length;
    expect((await x.replies.drafts.send(x.h.actor("lead"), d2.id)).state).toBe("unconfirmed");
    expect(x.h.email.sent.length).toBe(count);
  });

  it("a holder of replies.approve writing by hand sends in one step; cancel stops a draft", async () => {
    const x = await buildEngagementHarness();
    const id = await classified(x);
    const d = await x.replies.drafts.create(x.h.actor("lead"), id, { statements: HAND });
    const sent = await x.replies.drafts.send(x.h.actor("lead"), d.id);
    expect(sent).toMatchObject({ state: "sent", approval: { approverId: "lead-1", versionNo: 1 } });
    const id2 = await classified(x);
    const d2 = await x.replies.drafts.create(x.h.actor("operator"), id2, { statements: HAND });
    // Written by someone else: the approver must approve first.
    expect((await refusal(x.replies.drafts.send(x.h.actor("lead"), d2.id))).codes).toEqual([
      "approval_required",
    ]);
    expect(x.replies.drafts.cancel(x.h.actor("operator"), d2.id).state).toBe("cancelled");
    expect(
      (await refusal(() => x.replies.drafts.cancel(x.h.actor("operator"), d2.id))).codes,
    ).toEqual(["draft_not_editable"]);
  });
});
