import { describe, expect, it } from "vitest";
import { DeliveryEvents } from "../src/modules/campaigns/index.js";
import { applyOptOut, checkSuppression } from "../src/modules/contacts/index.js";
import { approvedCampaign } from "../test-support/campaign-flow.js";

// Feature 009 US7 (tasks T065, T066; quickstart V22, V29 to V33, V36): send once, within the limits, with
// every pre-send check repeated; retries, ambiguity and delivery events.

const queued = async (options: Parameters<typeof approvedCampaign>[0] = {}) => {
  const r = await approvedCampaign(options);
  r.h.send.queue(r.h.lead(), r.c.id);
  return r;
};
const states = (h: Awaited<ReturnType<typeof queued>>["h"], id: string) =>
  h.messages.list(h.reader(), id).map((m) => m.state);

describe("sending", () => {
  it("V29: queues covered messages with message.queued, sends each once through the provider", async () => {
    const { h, c, ids } = await queued();
    expect(states(h, c.id)).toEqual(["queued", "queued"]);
    expect(h.outboxOf("message.queued")).toHaveLength(2);
    expect(h.campaigns.get(h.reader(), c.id).state).toBe("sending");
    await h.runSends();
    expect(h.email.sent).toHaveLength(2);
    const first = h.email.sent[0]!;
    expect(first).toMatchObject({
      from: { name: "Netspective", address: "team@mail.netspective.example" },
      replyTo: "replies@netspective.example",
      to: "alex.interop@northvale-hie.example",
      subject: "A practical note on sender onboarding",
    });
    expect(first.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(first.text).toContain("Unsubscribe: ");
    expect(Object.values(first.tags).join(" ")).not.toContain("@");
    expect(states(h, c.id)).toEqual(["sent", "sent"]);
    // Feature 010 task T012: the Message-ID each send used is recorded once, for matching replies.
    const refs = h.db.raw
      .prepare("SELECT thread_ref FROM message WHERE state = 'sent' ORDER BY rowid")
      .all() as {
      thread_ref: string;
    }[];
    expect(refs.map((r) => r.thread_ref)).toEqual([
      "<fake-msg-1@fake.example>",
      "<fake-msg-2@fake.example>",
    ]);
    expect(() =>
      h.db.raw.prepare("UPDATE message SET thread_ref = 'x' WHERE thread_ref IS NOT NULL").run(),
    ).toThrow(/set once/);
    expect(h.campaigns.get(h.reader(), c.id).state).toBe("completed");
    expect(h.outboxOf("message.sent")).toHaveLength(2);
    expect(h.outboxOf("message.sent")[0]).toMatchObject({ provider: "fake" });
    expect(ids["pat"]).toBeTruthy();
    expect(h.email.requests.some((r) => r.to === "pat.unsubscribed@example.org")).toBe(false);
  });

  it("V30: duplicate jobs, a re-run and a duplicate enqueue produce one provider call per message", async () => {
    const { h, c } = await queued();
    const m = h.messages.list(h.reader(), c.id)[0]!;
    h.send.release();
    h.send.release();
    expect(h.count("job", "queue = 'email.send'")).toBe(2);
    await Promise.all([h.send.send(m.id), h.send.send(m.id)]);
    await h.send.send(m.id);
    await h.runSends();
    expect(h.email.sent.filter((s) => s.tags["message_id"] === m.id)).toHaveLength(1);
    expect(h.count("send_attempt", `message_id = '${m.id}'`)).toBe(1);
    // A crash after the provider call leaves the message `sending`; a re-run never sends again.
    const again = await queued();
    const x = again.h.messages.list(again.h.reader(), again.c.id)[0]!;
    again.h.db.raw.prepare("UPDATE message SET state = 'sending' WHERE id = ?").run(x.id);
    expect(await again.h.send.send(x.id)).toBe("ignored");
    expect(again.h.email.sent).toHaveLength(0);
  });

  it("V31: a temporary error waits and retries, never ends failed, and shows provider_unavailable after the cap", async () => {
    const { h, c } = await queued();
    h.email.failWith("provider_unavailable");
    await h.runSends();
    expect(states(h, c.id)).toEqual(["queued", "queued"]);
    expect(h.count("send_attempt", "outcome = 'retryable'")).toBe(2);
    for (let i = 0; i < 5; i++) {
      h.advance(3_700_000);
      await h.runSends();
    }
    expect(states(h, c.id)).toEqual(["queued", "queued"]);
    const view = h.campaigns.get(h.reader(), c.id);
    expect(view.state).toBe("sending");
    expect(view.notices).toContain("provider_unavailable");
    h.email.recover();
    h.advance(3_700_000);
    await h.runSends();
    expect(states(h, c.id)).toEqual(["sent", "sent"]);
  });

  it("V31: a permanent error fails without retry; an ambiguous one is unconfirmed and never retried", async () => {
    const { h, c } = await queued();
    h.email.failNext("rejected_address");
    h.email.failNext("timeout");
    await h.runSends();
    expect(states(h, c.id).sort()).toEqual(["failed", "unconfirmed"]);
    h.advance(3_700_000);
    await h.runSends();
    expect(h.email.requests).toHaveLength(2);
    expect(h.campaigns.get(h.reader(), c.id).state).toBe("completed");
  });

  it("V22, V33: a recipient unsubscribed, suppressed or refused after queueing is skipped and never sent", async () => {
    const { h, c, ids } = await queued();
    h.db.transaction((tx) =>
      applyOptOut(
        tx,
        {
          contactId: ids["alex"]!.id,
          emailHash: ids["alex"]!.emailHash,
          kind: "unsubscribe",
          source: "link",
        },
        h.now,
      ),
    );
    h.consent.set(ids["taylor"]!.id, "not_given");
    await h.runSends();
    expect(h.email.sent).toHaveLength(0);
    const ms = h.messages.list(h.reader(), c.id);
    expect(ms.map((m) => [m.state, m.skipCode])).toEqual([
      ["skipped", "unsubscribed"],
      ["skipped", "permission_refused"],
    ]);
    expect(h.outboxOf("message.skipped").map((e) => e["reason"])).toEqual([
      "unsubscribed",
      "permission_refused",
    ]);
    expect(h.count("eligibility_check", "phase = 'send'")).toBe(2);
    const r = h.campaigns
      .get(h.reader(), c.id)
      .recipients.find((x) => x.contactId === ids["alex"]!.id)!;
    expect(r.lastSendCheck?.reasons).toEqual(["unsubscribed"]);
  });

  it("a withdrawn claim or an unverified identity at send time stops the send; sending off holds", async () => {
    const withdrawn = await queued();
    withdrawn.h.db.raw.prepare("UPDATE claim SET status = 'withdrawn'").run();
    await withdrawn.h.runSends();
    expect(
      withdrawn.h.messages.list(withdrawn.h.reader(), withdrawn.c.id).map((m) => m.skipCode),
    ).toEqual(["approval_stale", "approval_stale"]);
    const off = await queued({ sendingOn: false });
    await off.h.runSends();
    expect(states(off.h, off.c.id)).toEqual(["queued", "queued"]);
    expect(off.h.campaigns.get(off.h.reader(), off.c.id).notices).toContain("sending_off");
    off.h.sending.on = true;
    off.h.advance(400_000);
    await off.h.runSends();
    expect(states(off.h, off.c.id)).toEqual(["sent", "sent"]);
  });

  it("V32: over the rate limit the rest wait and none are dropped", async () => {
    const { h, c } = await approvedCampaign();
    h.campaignsStack.send["settings"].limits = { perSecond: 1, perHour: 1, perDomainPerHour: 1 };
    h.send.queue(h.lead(), c.id);
    await h.runSends();
    expect(states(h, c.id).sort()).toEqual(["queued", "sent"]);
    h.advance(3_700_000);
    await h.runSends();
    expect(states(h, c.id)).toEqual(["sent", "sent"]);
  });

  it("audits every attempt and skip with no address or body", async () => {
    const { h } = await queued();
    await h.runSends();
    const audit = JSON.stringify(
      h.db.raw.prepare("SELECT before_summary, after_summary FROM audit_event").all(),
    );
    const events = JSON.stringify(h.db.raw.prepare("SELECT payload FROM outbox_event").all());
    for (const text of [audit, events]) {
      expect(text).not.toMatch(/@northvale-hie\.example|@example\.org/);
      expect(text).not.toContain("Rejection review is where");
      expect(text).not.toContain("A practical note on sender onboarding");
    }
    expect(h.auditOf("message.send").length).toBe(2);
  });
});

describe("delivery events", () => {
  it("V36: stores events once, and a hard bounce or a complaint suppresses at once; a soft bounce does not", async () => {
    const { h, ids } = await queued();
    await h.runSends();
    const sent = h.email.sent;
    const record = (
      id: string,
      kind: "delivered" | "bounced_hard" | "bounced_soft" | "complained",
      pm: string,
    ) =>
      h.db.transaction((tx) =>
        DeliveryEvents.record(
          tx,
          {
            provider: "fake",
            providerEventId: id,
            providerMessageId: pm,
            kind,
            occurredAt: h.now().toISOString(),
          },
          h.now,
        ),
      );
    expect(record("e1", "delivered", sent[0]!.providerMessageId)).toEqual({ recorded: true });
    expect(record("e1", "delivered", sent[0]!.providerMessageId)).toEqual({ recorded: false });
    expect(record("e2", "bounced_soft", sent[1]!.providerMessageId)).toEqual({ recorded: true });
    const suppressed = (k: string) =>
      h.db.transaction((tx) =>
        checkSuppression(tx, { contactId: ids[k]!.id, emailHash: ids[k]!.emailHash }),
      ).suppressed;
    expect(suppressed("taylor")).toBe(false);
    record("e3", "bounced_hard", sent[1]!.providerMessageId);
    expect(suppressed("taylor")).toBe(true);
    record("e4", "complained", sent[0]!.providerMessageId);
    expect(suppressed("alex")).toBe(true);
    expect(h.count("delivery_event")).toBe(4);
    expect(
      h.db.raw
        .prepare("SELECT kind FROM email_optout ORDER BY rowid")
        .all()
        .map((r) => (r as { kind: string }).kind)
        .slice(-2),
    ).toEqual(["hard_bounce", "complaint"]);
    expect(record("e9", "delivered", "unknown-id")).toEqual({ recorded: false });
  });
});
