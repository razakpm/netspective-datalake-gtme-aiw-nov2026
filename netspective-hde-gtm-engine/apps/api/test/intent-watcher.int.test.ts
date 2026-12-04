import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";
import { WATCHED_EVENT_TYPES } from "../src/modules/intent/index.js";
import { buildIntentHarness, type IntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T041 (quickstart V25, V26, V28, V29): re-evaluation on change through the outbox cursor.

const pending = (h: IntentHarness) =>
  (
    h.db.raw
      .prepare("SELECT account_id, reasons_json FROM intent_pending ORDER BY account_id")
      .all() as {
      account_id: string;
      reasons_json: string;
    }[]
  ).map((r) => ({ account: r.account_id, reasons: JSON.parse(r.reasons_json) as string[] }));
const emit = (h: IntentHarness, type: string, payload: Record<string, unknown>) =>
  h.db.raw
    .prepare(
      `INSERT INTO outbox_event (id, type, schema_version, occurred_at, actor_type, payload, provenance)
       VALUES (?, ?, 1, ?, 'system', ?, '{}')`,
    )
    .run(uuidv7(), type, h.now().toISOString(), JSON.stringify(payload));
/** Run the watcher once the batch window has passed. */
const settle = async (h: IntentHarness) => {
  h.watcher.collect();
  h.advance(11_000);
  return h.watcher.run();
};

describe("the intent watcher", () => {
  it("maps each watched event to the right account", async () => {
    const h = buildIntentHarness();
    const { o, c, s } = h.northvale();
    h.watcher.collect(); // consume the seeding events
    h.db.raw.prepare("DELETE FROM intent_pending").run();
    const direct = { account_id: o.id };
    const cases: [string, Record<string, unknown>][] = [
      ["icp.fit_assessed", direct],
      ["signal.discovered", direct],
      ["signal.reviewed", { signal_id: s }],
      ["hypothesis.created", direct],
      ["hypothesis.updated", direct],
      ["account.researched", direct],
      ["offer.recommended", direct],
      ["contact.identified", direct],
      ["engagement.recorded", direct],
      ["problem.validated", { qualification_id: "q-x", ...direct }],
      ["qualification.updated", { qualification_id: "q-x", ...direct }],
      ["buyer_statement.confirmed", { signal_id: s }],
      ["contact.unsubscribed", { contact_id: c.id }],
      ["message.unsubscribed", { contact_id: c.id }],
      ["message.replied", direct],
    ];
    for (const [type, payload] of cases) {
      emit(h, type, payload);
      h.watcher.collect();
      expect(pending(h), type).toEqual([
        { account: o.id, reasons: expect.arrayContaining([type]) },
      ]);
      h.db.raw.prepare("DELETE FROM intent_pending").run();
    }
    expect(WATCHED_EVENT_TYPES).toEqual(
      expect.arrayContaining([
        "workshop.requested",
        "workshop.booked",
        "workshop.held",
        "workshop.findings_recorded",
        "offer.requested",
        "lead_magnet.downloaded",
        "reply.classified",
        "scope.requested",
        "offer.capacity.changed",
        "offer.updated",
        "capability.updated",
      ]),
    );
    expect(WATCHED_EVENT_TYPES).not.toContain("account.created");
  });

  it("queues every account with a current or accepted action on a capacity or offer change; ignores its own events", async () => {
    const h = buildIntentHarness();
    const n = h.northvale();
    const r = h.riverbend();
    await h.evaluate(n.o.id);
    await h.evaluate(r.o.id);
    h.watcher.collect();
    h.db.raw.prepare("DELETE FROM intent_pending").run();
    emit(h, "offer.capacity.changed", {
      offer_id: "offer-6",
      period_kind: "month",
      limit_sessions: 3,
    });
    h.watcher.collect();
    expect(
      pending(h)
        .map((p) => p.account)
        .sort(),
    ).toEqual([n.o.id, r.o.id].sort());
    h.db.raw.prepare("DELETE FROM intent_pending").run();
    emit(h, "nba.proposed", { action_id: "x", account_id: n.o.id });
    h.watcher.collect();
    expect(pending(h)).toEqual([]);
  });

  it("V29: ten events for one account close together give one evaluation", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    await settle(h);
    const before = (
      h.db.raw
        .prepare("SELECT count(*) n FROM intent_assessment WHERE account_id = ?")
        .get(o.id) as { n: number }
    ).n;
    for (let i = 0; i < 10; i++) {
      emit(h, "engagement.recorded", { account_id: o.id });
      h.advance(500);
    }
    h.watcher.collect();
    expect((await h.watcher.evaluatePending()).evaluated).toBe(0); // the batch window is still open
    h.advance(11_000);
    expect((await h.watcher.run()).evaluated).toBe(1);
    const after = (
      h.db.raw
        .prepare("SELECT count(*) n FROM intent_assessment WHERE account_id = ?")
        .get(o.id) as { n: number }
    ).n;
    expect(after - before).toBe(1);
    expect(
      h.db.raw
        .prepare(
          "SELECT trigger FROM intent_assessment WHERE account_id = ? ORDER BY version_no DESC LIMIT 1",
        )
        .get(o.id),
    ).toEqual({ trigger: "event" });
  });

  it("is idempotent: running again from the same cursor changes nothing", async () => {
    const h = buildIntentHarness();
    h.northvale();
    await settle(h);
    const n = (h.db.raw.prepare("SELECT count(*) n FROM intent_assessment").get() as { n: number })
      .n;
    h.advance(11_000);
    expect(await h.watcher.run()).toMatchObject({ read: 0, evaluated: 0 });
    expect(
      (h.db.raw.prepare("SELECT count(*) n FROM intent_assessment").get() as { n: number }).n,
    ).toBe(n);
  });

  it("V25: Offer 6 filling supersedes the open invitation with reason capacity within one tick plus the batch", async () => {
    const h = buildIntentHarness();
    const { o } = h.riverbend();
    const first = (await h.evaluated(o.id)).action!;
    expect(first.action).toBe("invite_offer_6");
    h.watcher.collect();
    h.fillOffer6();
    // Bookings emit no event: the tick's capacity check finds the full offer, the next tick evaluates it.
    const start = h.now().getTime();
    await h.watcher.run();
    h.advance(10_000);
    await h.watcher.run();
    expect(h.now().getTime() - start).toBeLessThanOrEqual(40_000);
    expect(h.actions.get(h.operator(), first.id)).toMatchObject({
      state: "superseded",
      supersededReason: "capacity",
    });
    expect(h.current(o.id).action!.action).not.toBe("invite_offer_6");
  });

  it("V26: an unsubscribe supersedes the open contact action with reason suppression", async () => {
    const h = buildIntentHarness();
    const { o, c } = h.northvale();
    const first = (await h.evaluated(o.id)).action!;
    expect(first.target.kind).toBe("contact");
    h.watcher.collect();
    h.unsubscribe(c);
    await settle(h);
    expect(h.actions.get(h.operator(), first.id)).toMatchObject({
      state: "superseded",
      supersededReason: "suppression",
    });
  });

  it("V28: an accepted action is never changed; it is flagged when inputs change, then when it is no longer allowed", async () => {
    const h = buildIntentHarness();
    const { o, c } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    h.actions.decide(h.operator(), a.id, { decision: "accept" });
    h.watcher.collect();
    h.signal(o.id);
    emit(h, "signal.discovered", { account_id: o.id });
    await settle(h);
    let got = h.actions.get(h.operator(), a.id);
    expect(got).toMatchObject({ state: "accepted", noLongerAllowed: null });
    expect(got.inputsChangedAt).not.toBeNull();
    expect(h.outbox("nba.flagged")).toEqual([
      { action_id: a.id, account_id: o.id, rule: "inputs_changed" },
    ]);
    h.unsubscribe(c);
    await settle(h);
    got = h.actions.get(h.operator(), a.id);
    expect(got).toMatchObject({ state: "accepted", noLongerAllowed: "target_not_contactable" });
    expect(got.decisions).toHaveLength(1);
    expect(h.outbox("nba.flagged").at(-1)).toEqual({
      action_id: a.id,
      account_id: o.id,
      rule: "target_not_contactable",
    });
  });
});
