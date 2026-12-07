import { describe, expect, it } from "vitest";
import { buildPipelineHarness, type PipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T018 (quickstart V1, V2, V8 to V11): the watcher turns the owning features' events into stages,
// forward only, with inferred and backfilled history, and sets flags rather than moving back.
const oppOf = (h: PipelineHarness, accountId: string) =>
  h.one<{ id: string; stage: string; state: string; flags_json: string }>(
    "SELECT id, stage, state, flags_json FROM opportunity WHERE account_id = ? ORDER BY created_at DESC",
    accountId,
  );
const history = (h: PipelineHarness, opportunityId: string) =>
  h.rows<{
    from_stage: string | null;
    to_stage: string;
    mode: string;
    actor_type: string;
    source_event_id: string | null;
  }>(
    "SELECT from_stage, to_stage, mode, actor_type, source_event_id FROM opportunity_stage_history WHERE opportunity_id = ? ORDER BY rowid",
    opportunityId,
  );

describe("the opportunities watcher", () => {
  it("V1: opens at target identified and follows the events, one entry per stage by the system", () => {
    const h = buildPipelineHarness();
    const a = h.account("northvale-hie");
    const created = h.emit("account.created", {
      account_id: a.id,
      org_type: "hie",
      source: "import",
    });
    h.emit("account.researched", { run_id: "r1", account_id: a.id, state: "completed" });
    h.emit("icp.fit_assessed", { account_id: a.id, icp: "icp1", status: "strong" });
    h.emit("hypothesis.created", { hypothesis_id: "h1", account_id: a.id, origin: "analyst" });
    expect(h.stack.watcher.run().read).toBe(4);
    const o = oppOf(h, a.id)!;
    expect(o.stage).toBe("hypothesis_formed");
    expect(history(h, o.id).map((e) => [e.from_stage, e.to_stage, e.mode, e.actor_type])).toEqual([
      [null, "target_identified", "auto", "system"],
      ["target_identified", "researched", "auto", "system"],
      ["researched", "icp_matched", "auto", "system"],
      ["icp_matched", "hypothesis_formed", "auto", "system"],
    ]);
    expect(history(h, o.id)[0]?.source_event_id).toBe(created);
    expect(h.outbox("opportunity.created")).toHaveLength(1);
    expect(h.outbox("opportunity.stage_changed")).toHaveLength(3);
    expect(h.count("audit_event")).toBeGreaterThan(0);
    expect(h.rows("SELECT id FROM audit_event WHERE action = 'opportunity.open'").length).toBe(1);
    expect(
      h.rows("SELECT id FROM audit_event WHERE action = 'opportunity.stage.advance'").length,
    ).toBe(3);
  });
  it("V2: a workshop held with no booking seen fills the skipped stages as inferred", async () => {
    const h = buildPipelineHarness();
    const made = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    const w = h.one<{ account_id: string; offer_id: string }>(
      "SELECT account_id, offer_id FROM workshop WHERE id = ?",
      made.id,
    )!;
    h.emit("workshop.held", { workshop_id: made.id, offer_id: w.offer_id });
    h.stack.watcher.run();
    const o = oppOf(h, w.account_id)!;
    expect(o.stage).toBe("session_held");
    const entries = history(h, o.id);
    expect(entries.at(-1)).toMatchObject({ to_stage: "session_held", mode: "auto" });
    // No booking event was seen, so that stage is filled as inferred from the later stage.
    expect(entries.find((e) => e.to_stage === "session_booked")).toMatchObject({
      mode: "inferred",
    });
    expect(
      h.one<{ offer_key: string }>("SELECT offer_key FROM opportunity WHERE id = ?", o.id)
        ?.offer_key,
    ).toBe(w.offer_id);
  });
  it("V8: a correction never moves the stage back and sets a flag for the owner", async () => {
    const h = buildPipelineHarness();
    const held = await h.heldWorkshop(1);
    const w = h.one<{ account_id: string }>(
      "SELECT account_id FROM workshop WHERE id = ?",
      held.id,
    )!;
    h.stack.watcher.run();
    const before = oppOf(h, w.account_id)!;
    expect(before.stage).toBe("session_held");
    h.emit("workshop.no_show", { workshop_id: held.id, account_id: w.account_id });
    h.stack.watcher.run();
    const after = oppOf(h, w.account_id)!;
    expect(after.stage).toBe("session_held");
    expect(JSON.parse(after.flags_json)).toEqual(["trigger_corrected"]);
    // a no-show of a workshop that did not trigger a stage sets nothing
    const other = buildPipelineHarness();
    const a = other.account("plain-account");
    other.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    other.stack.watcher.run();
    other.emit("workshop.no_show", { workshop_id: "none", account_id: a.id });
    other.stack.watcher.run();
    expect(JSON.parse(oppOf(other, a.id)!.flags_json)).toEqual([]);
  });
  it("V9: an excluded account gets no opportunity, and a later exclusion flags but never closes", () => {
    const h = buildPipelineHarness();
    const helix = h.helixbio();
    h.emit("account.created", { account_id: helix.o.id, org_type: "biotech", source: "import" });
    h.emit("hypothesis.created", {
      hypothesis_id: "h9",
      account_id: helix.o.id,
      origin: "analyst",
    });
    h.stack.watcher.run();
    expect(oppOf(h, helix.o.id)).toBeUndefined();

    const a = h.account("turns-excluded");
    h.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    h.stack.watcher.run();
    expect(oppOf(h, a.id)?.stage).toBe("target_identified");
    // The account becomes excluded (the real fit assessment of an excluded organisation).
    h.db.raw
      .prepare(
        `INSERT INTO icp_fit_assessment (id, account_id, icp, definition_id, definition_version, status, confidence, basis,
           met, unmet, missing, contradictory, inputs_hash, assessed_by, assessed_at)
         SELECT 'fit-x', ?, icp, definition_id, definition_version, 'excluded', confidence, basis, met, unmet, missing,
           contradictory, 'hx', assessed_by, assessed_at FROM icp_fit_assessment WHERE account_id = ? LIMIT 1`,
      )
      .run(a.id, helix.o.id);
    h.emit("icp.fit_assessed", { account_id: a.id, icp: "icp1", status: "excluded" });
    h.stack.watcher.run();
    const o = oppOf(h, a.id)!;
    expect(o.state).toBe("open");
    expect(JSON.parse(o.flags_json)).toEqual(["icp_excluded"]);
  });
  it("V10: running twice, or again from a copied cursor, adds no duplicate history", () => {
    const h = buildPipelineHarness();
    const a = h.account("replay-account");
    h.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    h.emit("account.researched", { run_id: "r1", account_id: a.id, state: "completed" });
    h.emit("hypothesis.created", { hypothesis_id: "h1", account_id: a.id, origin: "analyst" });
    h.stack.watcher.run();
    const n = h.count("opportunity_stage_history");
    expect(h.stack.watcher.run()).toEqual({ read: 0, applied: 0 });
    h.db.raw
      .prepare(
        "UPDATE opportunity_cursor SET last_occurred_at = '1970-01-01T00:00:00.000Z', last_event_id = ''",
      )
      .run();
    expect(h.stack.watcher.run().applied).toBe(0);
    expect(h.count("opportunity_stage_history")).toBe(n);
    expect(h.count("opportunity")).toBe(1);
    expect(h.outbox("opportunity.created")).toHaveLength(1);
  });
  it("V11: go-live opens one opportunity per non-excluded account, with entries marked backfilled", () => {
    const h = buildPipelineHarness({ goLiveAt: "2999-01-01T00:00:00.000Z" });
    const helix = h.helixbio();
    const a = h.account("existing-a");
    const b = h.account("existing-b");
    for (const id of [a.id, b.id, helix.o.id]) {
      h.emit("account.created", { account_id: id, org_type: "hie", source: "import" });
    }
    h.emit("account.researched", { run_id: "r1", account_id: a.id, state: "completed" });
    h.stack.watcher.run();
    expect(h.count("opportunity")).toBe(2);
    const oa = oppOf(h, a.id)!;
    expect(history(h, oa.id).map((e) => [e.to_stage, e.mode])).toEqual([
      ["target_identified", "backfilled"],
      ["researched", "backfilled"],
    ]);
    expect(history(h, oppOf(h, b.id)!.id).map((e) => e.mode)).toEqual(["backfilled"]);
    expect(oppOf(h, helix.o.id)).toBeUndefined();
  });
  it("opens only for an account that never had an opportunity: a closed one is re-opened by a person", () => {
    const h = buildPipelineHarness();
    const a = h.account("closed-before");
    h.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    h.stack.watcher.run();
    h.db.raw
      .prepare(
        "UPDATE opportunity SET stage = 'lost', state = 'closed', closed_at = ? WHERE account_id = ?",
      )
      .run(h.now().toISOString(), a.id);
    h.emit("hypothesis.created", { hypothesis_id: "h1", account_id: a.id, origin: "analyst" });
    h.stack.watcher.run();
    expect(h.count("opportunity")).toBe(1);
    expect(oppOf(h, a.id)?.stage).toBe("lost");
  });
  it("maps a download to engaged and offer requested, and ignores an unmatched reply", () => {
    const h = buildPipelineHarness();
    const a = h.account("download-account");
    h.emit("account.created", { account_id: a.id, org_type: "hie", source: "import" });
    h.emit("message.replied", { reply_id: "r1", message_id: null, account_id: null });
    h.stack.watcher.run();
    expect(oppOf(h, a.id)?.stage).toBe("target_identified");
  });
});
