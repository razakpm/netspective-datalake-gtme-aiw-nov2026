import { describe, expect, it } from "vitest";
import { buildPipelineHarness, type FixtureStep } from "../test-support/pipeline-harness.js";

// Feature 012 task T015: the harness smoke test.
describe("the pipeline harness", () => {
  it("builds the stack, the fake clock and the real owning services", async () => {
    const h = buildPipelineHarness();
    expect(h.stack.settings).toMatchObject({ crmProvider: "none", crmMaxAttempts: 8 });
    expect(h.startedAt.toISOString()).toBe(h.now().toISOString());
    h.advanceToDay(3);
    expect(h.now().toISOString()).toBe(h.day(3).toISOString());
    h.advanceToDay(1);
    expect(h.now().toISOString()).toBe(h.day(3).toISOString());
    const q = await h.open(1);
    expect(h.one("SELECT id FROM qualification WHERE id = ?", q.id)).toBeDefined();
  });
  it("seeds the reference rows and sets go-live to the epoch unless asked", () => {
    expect(
      buildPipelineHarness().one<{ go_live_at: string }>(
        "SELECT go_live_at FROM opportunity_cursor",
      )?.go_live_at,
    ).toBe("1970-01-01T00:00:00.000Z");
    expect(
      buildPipelineHarness({ goLiveAt: "2026-12-01T00:00:00.000Z" }).one<{ go_live_at: string }>(
        "SELECT go_live_at FROM opportunity_cursor",
      )?.go_live_at,
    ).toBe("2026-12-01T00:00:00.000Z");
    const h = buildPipelineHarness();
    expect(h.count("experiment")).toBe(1);
    expect(h.count("kpi_target")).toBe(3);
    expect(h.count("saved_report")).toBe(8);
  });
  it("publishes events through the real outbox and creates synthetic accounts", () => {
    const h = buildPipelineHarness();
    const a = h.account("harbor-clinic-group", { name: "Harbor Clinic Group" });
    h.emit("opportunity.created", { opportunity_id: "o1", account_id: a.id, previous_id: null });
    expect(h.outbox("opportunity.created")).toEqual([
      { opportunity_id: "o1", account_id: a.id, previous_id: null },
    ]);
    expect(h.one("SELECT name FROM account WHERE id = ?", a.id)).toEqual({
      name: "Harbor Clinic Group",
    });
  });
  it("loads the synthetic fixtures", () => {
    const h = buildPipelineHarness();
    const core = h.fixture<{ steps: FixtureStep[]; accounts: Record<string, string> }>(
      "events-core",
    );
    expect(Object.keys(core.accounts)).toEqual([
      "northvale-hie",
      "riverbend-health",
      "harbor-clinic-group",
      "helixbio",
      "metro-health-partners",
      "coastal-hie",
    ]);
    expect(core.steps.map((s) => s.day)).toEqual(
      [...core.steps.map((s) => s.day)].sort((a, b) => a - b),
    );
    const cohorts = h.fixture<{ cohorts: { name: string }[] }>("experiment-cohorts");
    expect(cohorts.cohorts.map((c) => c.name)).toEqual([
      "four-held",
      "five-held",
      "five-held-two-missing",
      "suppressed-contact",
    ]);
    expect(h.fixture<{ periods: { key: string }[] }>("periods").periods.length).toBe(5);
  });
  it("unsubscribes a synthetic contact through the real opt-out path", () => {
    const h = buildPipelineHarness();
    const o = h.northvale();
    h.unsubscribe(o.c);
    expect(h.one("SELECT kind FROM email_optout WHERE contact_id = ?", o.c.id)).toBeDefined();
  });
});
