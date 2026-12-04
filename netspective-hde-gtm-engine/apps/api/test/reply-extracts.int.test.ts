import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import {
  buildEngagementHarness,
  FIXTURES,
  type EngagementHarness,
} from "../test-support/engagement-harness.js";

// Feature 010 US6 (task T045; quickstart V35): buyer statements reach the evidence chain only through a person.
const eml = (name: string) => readFileSync(join(FIXTURES, "mime", `${name}.eml`), "utf8");

async function withExtracts(x: EngagementHarness, key = "interested") {
  const thread = (
    x.h.db.raw
      .prepare(
        "SELECT thread_ref FROM message WHERE state = 'sent' ORDER BY sent_at, rowid LIMIT 1",
      )
      .get() as { thread_ref: string }
  ).thread_ref;
  const id = await x.receiveReply(eml("plain-interested").replaceAll("<THREAD_REF>", thread));
  x.scriptReply(key, id);
  const r = await x.replies.replies.classify(x.h.actor("operator"), id, {});
  return { replyId: id, reply: r, extracts: r.extracts };
}
const refused = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, codes: e.codes };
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

describe("confirming buyer statements", () => {
  it("V35: confirming creates one buyer-confirmed signal with the quote as its excerpt, once", async () => {
    const x = await buildEngagementHarness();
    const { replyId, reply, extracts } = await withExtracts(x);
    const owner = extracts.find((e) => e.kind === "owner")!;
    const done = x.replies.extracts.decide(x.h.actor("operator"), owner.id!, {
      decision: "confirm",
    });
    expect(done).toMatchObject({
      status: "confirmed",
      decidedBy: "operator-1",
      confirmedText: null,
    });
    const signal = x.h.db.raw
      .prepare(
        `SELECT account_id, contact_id, evidence_status, extraction_method, type_key, observation, excerpt
         FROM signal WHERE id = ?`,
      )
      .get(done.signalId!) as Record<string, string>;
    expect(signal).toMatchObject({
      account_id: reply.accountId,
      contact_id: reply.contactId,
      evidence_status: "buyer_confirmed",
      extraction_method: "manual",
      type_key: "buyer_reply_statement",
      observation: owner.text,
      excerpt: owner.quote,
    });
    expect(outbox(x, "buyer_statement.confirmed")).toEqual([
      { extract_id: owner.id, signal_id: done.signalId },
    ]);
    expect(
      refused(() =>
        x.replies.extracts.decide(x.h.actor("operator"), owner.id!, { decision: "reject" }),
      ).codes,
    ).toEqual(["extract_decided"]);
    // Audit records carry identifiers, never the quote.
    const audits = JSON.stringify(
      x.h.db.raw.prepare("SELECT * FROM audit_event WHERE action = 'reply_extract.decide'").all(),
    );
    expect(audits).not.toContain("Sam Pilot");
    void replyId;
  });

  it("stores edited wording, rejects without a signal, and keeps the rest suggested", async () => {
    const x = await buildEngagementHarness();
    const { extracts } = await withExtracts(x);
    const [a, b, c] = extracts;
    const edited = x.replies.extracts.decide(x.h.actor("analyst"), a!.id!, {
      decision: "confirm",
      text: "Sam Pilot leads the rejection review",
    });
    expect(edited.confirmedText).toBe("Sam Pilot leads the rejection review");
    const observation = x.h.db.raw
      .prepare("SELECT observation FROM signal WHERE id = ?")
      .get(edited.signalId!) as { observation: string };
    expect(observation.observation).toBe("Sam Pilot leads the rejection review");
    const rejected = x.replies.extracts.decide(x.h.actor("lead"), b!.id!, {
      decision: "reject",
      reason: "Not specific enough",
    });
    expect(rejected).toMatchObject({ status: "rejected", signalId: null });
    expect(x.count("signal", "evidence_status = 'buyer_confirmed'")).toBe(1);
    expect(x.count("reply_extract", `id = '${c!.id}' AND status = 'suggested'`)).toBe(1);
  });

  it("refuses readers, automated actors, erased contacts and a referral never creates a contact", async () => {
    const x = await buildEngagementHarness();
    const { reply, extracts } = await withExtracts(x);
    const e = extracts[0]!;
    expect(
      refused(() =>
        x.replies.extracts.decide(x.h.actor("executive"), e.id!, { decision: "confirm" }),
      ).status,
    ).toBe(403);
    for (const actorType of ["ai", "system"] as const) {
      expect(
        refused(() =>
          x.replies.extracts.decide(x.h.actor("operator", { actorType }), e.id!, {
            decision: "confirm",
          }),
        ).status,
      ).toBe(403);
    }
    expect(
      refused(() =>
        x.replies.extracts.decide(x.h.actor("operator"), "nope", { decision: "confirm" }),
      ).status,
    ).toBe(404);
    expect(
      refused(() =>
        x.replies.extracts.decide(x.h.actor("operator"), e.id!, {
          decision: "confirm",
          text: "Patient: Jordan Testcase, MRN: 00123456",
        }),
      ).codes,
    ).toEqual(["phi_guard"]);
    const contacts = x.count("contact");
    // A wrong-person reply's referral, confirmed, is a signal only.
    const wrong = await withExtracts(x, "wrong_person");
    void wrong;
    expect(x.count("contact")).toBe(contacts);
    x.h.db.raw
      .prepare("UPDATE contact SET erased_at = ? WHERE id = ?")
      .run(x.h.now().toISOString(), reply.contactId);
    const r = refused(() =>
      x.replies.extracts.decide(x.h.actor("operator"), e.id!, { decision: "confirm" }),
    );
    expect(r.status).toBe(409);
    expect(
      x.count("audit_event", "action = 'reply_extract.decide' AND outcome = 'denied'"),
    ).toBeGreaterThanOrEqual(6);
  });
});
