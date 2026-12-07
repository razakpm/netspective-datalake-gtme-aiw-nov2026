import type { FakeCrm } from "@gtm/providers";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildPipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T049 (quickstart V34 to V37): the optional CRM sync is off by default, push-only, and never blocks
// a stage change.
const attempt = (fn: () => unknown): HttpError | undefined => {
  try {
    fn();
  } catch (e) {
    return e as HttpError;
  }
  return undefined;
};
const fake = (h: ReturnType<typeof buildPipelineHarness>) => h.stack.crm as FakeCrm;
const open = (h: ReturnType<typeof buildPipelineHarness>, key = "crm-a") => {
  const a = h.account(key, { name: "Synthetic CRM Account" });
  return {
    a,
    o: h.stack.pipeline.open(h.operator(), { accountId: a.id, reasonCode: "new_interest" }),
  };
};

describe("with the CRM off", () => {
  it("V34: sends nothing and queues nothing (the default)", async () => {
    const h = buildPipelineHarness();
    expect(h.stack.crm).toBeNull();
    const { o } = open(h);
    h.stack.pipeline.move(h.operator(), o.id, { to: "lost", reasonCode: "timing" });
    expect(h.count("crm_push")).toBe(0);
    expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 0, retried: 0 });
    const list = h.stack.crmSync.list(h.administrator(), {});
    expect(list).toEqual({ provider: "none", items: [] });
  });
});

describe("with the fake CRM on", () => {
  it("V35: pushes each creation, stage change, outcome and value once, with only the allowed fields, and stores the CRM reference", async () => {
    const h = buildPipelineHarness({ crm: true });
    const { a, o } = open(h);
    h.stack.pipeline.move(h.operator(), o.id, { to: "proposal", reasonCode: "buyer_confirmed" });
    const signal = h.buyerConfirm(a.id);
    h.stack.pipeline.recordValue(h.lead(), o.id, {
      amountMinor: 4_000_000,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    });
    h.stack.pipeline.move(h.operator(), o.id, {
      to: "won",
      reasonCode: "scope_agreed",
      outcome: { notes: "Scope agreed." },
    });
    // created, stage (proposal), value, stage (won), outcome (won)
    expect(h.count("crm_push")).toBe(5);
    const r = await h.stack.crmSync.run();
    expect(r).toEqual({ sent: 5, failed: 0, retried: 0 });
    expect(fake(h).calls).toHaveLength(5);
    expect(fake(h).calls.map((c) => c.push.stage)).toEqual([
      "target_identified",
      "proposal",
      "proposal",
      "won",
      "won",
    ]);
    for (const call of fake(h).calls) {
      expect(Object.keys(call.push).sort()).toEqual([
        "accountName",
        "crmRef",
        "occurredAt",
        "reasonCode",
        "reference",
        "stage",
        "value",
      ]);
      expect(call.push.accountName).toBe("Synthetic CRM Account");
    }
    expect(fake(h).calls[2]!.push.value).toEqual({ amountMinor: 4_000_000, currency: "USD" });
    expect(fake(h).calls[0]!.push.value).toBeNull();
    // no contact, note, evidence or free text in anything queued
    const queued = JSON.stringify(h.rows("SELECT payload_json FROM crm_push"));
    expect(queued).not.toMatch(/@|Scope agreed|evidence|buyer_statement/);
    const link = h.one<{ crm_ref: string }>(
      "SELECT crm_ref FROM crm_link WHERE opportunity_id = ?",
      o.id,
    );
    expect(link?.crm_ref).toMatch(/^crm-/);
    // a second run sends nothing more, and every push after the first carries the stored reference
    expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(
      fake(h)
        .calls.slice(1)
        .every((c) => c.push.crmRef === link?.crm_ref),
    ).toBe(true);
    expect(h.count("crm_push")).toBe(5);
  });
  it("pushes each change exactly once, in order, however often the job runs", async () => {
    const h = buildPipelineHarness({ crm: true });
    const { o } = open(h);
    h.stack.pipeline.move(h.operator(), o.id, { to: "scoping", reasonCode: "progress" });
    await Promise.all([h.stack.crmSync.run(), h.stack.crmSync.run()]);
    await h.stack.crmSync.run();
    expect(fake(h).calls.map((c) => c.push.stage)).toEqual(["target_identified", "scoping"]);
  });
  it("queues what the watcher does too", async () => {
    const h = buildPipelineHarness({ crm: true });
    const a = h.account("crm-watched");
    h.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    h.emit("account.researched", { run_id: "r1", account_id: a.id, state: "completed" });
    h.stack.watcher.run();
    await h.stack.crmSync.run();
    expect(fake(h).calls.map((c) => c.push.stage)).toEqual(["target_identified", "researched"]);
  });
  it("V36: an outage never blocks a stage change; the push retries with backoff, then fails, audited and listed", async () => {
    const h = buildPipelineHarness({ crm: true });
    const { o } = open(h);
    fake(h).failAll(true);
    const moved = h.stack.pipeline.move(h.operator(), o.id, {
      to: "scoping",
      reasonCode: "progress",
    });
    expect(moved.stage).toBe("scoping");
    const max = h.stack.settings.crmMaxAttempts;
    for (let i = 1; i < max; i++) {
      expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 0, retried: 1 });
      expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 0, retried: 0 }); // not due yet: backoff
      h.advance(2 ** i * 31_000 + 60_000);
    }
    expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 1, retried: 0 });
    const failed = h.stack.crmSync.list(h.administrator(), { state: "failed" });
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]).toMatchObject({
      state: "failed",
      attempts: max,
      lastError: "crm_unavailable",
    });
    expect(h.rows("SELECT id FROM audit_event WHERE action = 'crm.push.failed'")).toHaveLength(1);
    // later pushes for the same opportunity wait behind the failed one (order is kept)
    h.stack.pipeline.move(h.operator(), o.id, { to: "proposal", reasonCode: "buyer_confirmed" });
    fake(h).recover();
    expect((await h.stack.crmSync.run()).sent).toBe(0);
    // an administrator retries it; both go out in order
    const retried = h.stack.crmSync.retry(h.administrator(), failed.items[0]!.id);
    expect(retried).toMatchObject({ state: "pending", attempts: 0, lastError: null });
    // The first push (the creation) and the two behind it go out, in order, in one run.
    expect(await h.stack.crmSync.run()).toEqual({ sent: 3, failed: 0, retried: 0 });
    expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(fake(h).calls.map((c) => c.push.stage)).toEqual([
      "target_identified",
      "scoping",
      "proposal",
    ]);
  });
  it("a non-retryable error fails the push at once", async () => {
    const h = buildPipelineHarness({ crm: true });
    open(h);
    fake(h).failAll(false);
    expect(await h.stack.crmSync.run()).toEqual({ sent: 0, failed: 1, retried: 0 });
  });
  it("only crm.manage lists or retries; others are refused (audited), and a push that did not fail cannot be retried", async () => {
    const h = buildPipelineHarness({ crm: true });
    open(h);
    expect(attempt(() => h.stack.crmSync.list(h.lead(), {}))?.status).toBe(403);
    expect(attempt(() => h.stack.crmSync.list(h.operator(), {}))?.status).toBe(403);
    expect(attempt(() => h.stack.crmSync.list(h.automated("system"), {}))?.codes).toEqual([
      "human_required",
    ]);
    const id = h.stack.crmSync.list(h.administrator(), {}).items[0]!.id;
    expect(attempt(() => h.stack.crmSync.retry(h.lead(), id))?.status).toBe(403);
    expect(attempt(() => h.stack.crmSync.retry(h.administrator(), id))?.status).toBe(409);
    expect(attempt(() => h.stack.crmSync.retry(h.administrator(), "missing"))?.status).toBe(404);
    expect(
      h.rows("SELECT id FROM audit_event WHERE action LIKE 'crm.%refused' AND outcome = 'denied'")
        .length,
    ).toBe(6);
  });
  it("V37: nothing is pulled: a change in the CRM never reaches the engine", async () => {
    const h = buildPipelineHarness({ crm: true });
    const { o } = open(h);
    await h.stack.crmSync.run();
    const before = JSON.stringify(h.rows("SELECT * FROM opportunity"));
    // The provider interface has no read method, so there is nothing to call; whatever the CRM holds is untouched here.
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(h.stack.crm)).sort()).toEqual([
      "constructor",
      "failAll",
      "failNext",
      "recover",
      "upsertOpportunity",
    ]);
    await h.stack.crmSync.run();
    expect(JSON.stringify(h.rows("SELECT * FROM opportunity"))).toBe(before);
    expect(
      h.one<{ stage: string }>("SELECT stage FROM opportunity WHERE id = ?", o.id)?.stage,
    ).toBe("target_identified");
  });
});
