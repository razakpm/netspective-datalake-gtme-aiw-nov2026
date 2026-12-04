import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { nightlyDue } from "../src/modules/intent/index.js";
import { buildIntentHarness, type IntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T042 (quickstart V22 end, V27, V30): the nightly run and the go-live evaluation.
const DAY = 86_400_000;
const assessments = (h: IntentHarness, accountId: string) =>
  h.db.raw
    .prepare("SELECT trigger FROM intent_assessment WHERE account_id = ? ORDER BY version_no")
    .all(accountId) as { trigger: string }[];
const openCount = (h: IntentHarness) =>
  (
    h.db.raw
      .prepare("SELECT count(*) n FROM next_best_action WHERE state IN ('open','snoozed')")
      .get() as { n: number }
  ).n;

describe("the nightly run", () => {
  it("V27: expires actions past their review date and proposes a new one; none stays open past its date", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    h.advance(15 * DAY);
    const r = await h.nightly.run();
    expect(r.expired).toBe(1);
    expect(h.actions.get(h.operator(), a.id).state).toBe("expired");
    expect(h.outbox("nba.expired")).toEqual([{ action_id: a.id, account_id: o.id }]);
    const next = h.current(o.id).action!;
    expect(next.id).not.toBe(a.id);
    expect(next.state).toBe("open");
    const overdue = h.db.raw
      .prepare("SELECT count(*) n FROM next_best_action WHERE state = 'open' AND review_at <= ?")
      .get(h.now().toISOString()) as { n: number };
    expect(overdue.n).toBe(0);
    expect((await h.nightly.run()).expired).toBe(0);
  });

  it("V22: a snoozed action comes back after its date, re-evaluated (reopened when unchanged)", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    const until = new Date(h.now().getTime() + 10 * DAY).toISOString().slice(0, 10);
    h.actions.decide(h.operator(), a.id, { decision: "snooze", snoozedUntil: until });
    await h.nightly.run();
    expect(h.actions.get(h.operator(), a.id).state).toBe("snoozed");
    h.advance(11 * DAY);
    const r = await h.nightly.run();
    expect(r.snoozesEnded).toBe(1);
    expect(h.actions.get(h.operator(), a.id)).toMatchObject({ state: "open", snoozedUntil: null });
  });

  it("re-evaluates an account after a workshop no-show (no event exists for it)", async () => {
    const h = buildIntentHarness();
    await h.nightly.run();
    const made = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    await h.workshops.transition(h.operator(), made.id, {
      action: "book",
      lockNo: 1,
      scheduledAt: h.now().toISOString(),
    });
    h.advance(1000);
    await h.workshops.transition(h.operator(), made.id, {
      action: "no_show",
      lockNo: 2,
      note: "The buyer did not join.",
    });
    const accountId = (
      h.db.raw.prepare("SELECT account_id FROM workshop WHERE id = ?").get(made.id) as {
        account_id: string;
      }
    ).account_id;
    const before = assessments(h, accountId).length;
    const r = await h.nightly.run();
    expect(r.noShows).toBe(1);
    expect(assessments(h, accountId).length).toBe(before + 1);
    expect((await h.nightly.run()).noShows).toBe(0);
  });

  it("V30: go-live evaluates every account once, excluded ones included; again creates no duplicates", async () => {
    const h = buildIntentHarness();
    const ids = [h.northvale().o.id, h.summitcare().o.id, h.helixbio().o.id, h.riverbend().o.id];
    const r = await h.nightly.run();
    expect(r.goLive).toBe(4);
    for (const id of ids) expect(assessments(h, id)).toEqual([{ trigger: "go_live" }]);
    expect(openCount(h)).toBe(4);
    expect((await h.nightly.run()).goLive).toBe(0);
    expect(openCount(h)).toBe(4);
  });

  it("an administrator can queue every unassessed account (or all); others cannot", async () => {
    const h = buildIntentHarness();
    h.northvale();
    h.summitcare();
    expect(h.requests.evaluateAll(h.admin(), {})).toEqual({ queued: 2 });
    expect(h.requests.evaluateAll(h.admin(), {})).toEqual({ queued: 2 });
    expect(
      (h.db.raw.prepare("SELECT count(*) n FROM intent_pending").get() as { n: number }).n,
    ).toBe(2);
    await h.watcher.evaluatePending();
    expect(h.requests.evaluateAll(h.admin(), {})).toEqual({ queued: 0 });
    expect(h.requests.evaluateAll(h.admin(), { all: true })).toEqual({ queued: 2 });
    try {
      h.requests.evaluateAll(h.operator(), {});
      throw new Error("expected a refusal");
    } catch (e) {
      expect((e as HttpError).status).toBe(403);
      expect((e as HttpError).codes).toEqual(["administrator_required"]);
    }
  });

  it("runs once a day after its time", () => {
    expect(nightlyDue("02:00", new Date("2026-12-04T01:59:00.000Z"))).toBe(false);
    expect(nightlyDue("02:00", new Date("2026-12-04T02:00:00.000Z"))).toBe(true);
  });
});
