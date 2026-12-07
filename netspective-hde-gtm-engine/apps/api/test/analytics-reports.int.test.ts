import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import {
  buildPipelineHarness,
  type FixtureStep,
  type PipelineHarness,
} from "../test-support/pipeline-harness.js";

// Feature 012 task T046 (quickstart V31): each system report runs over the fixed set and matches a direct count; copies
// belong to their caller; the CSV matches the screen without any address.
interface Result {
  report: {
    id: string;
    reportKey: string;
    system: boolean;
    ownerUserId: string | null;
    name: string;
  };
  filters: Record<string, string>;
  columns: string[];
  rows: Record<string, string | number | null>[];
}
const range = (h: PipelineHarness) => ({
  from: h.day(0).toISOString().slice(0, 10),
  to: h.day(40).toISOString().slice(0, 10),
});
const run = (h: PipelineHarness, key: string, q: Record<string, string> = {}, who = h.lead()) =>
  h.stack.reports.run(who, `report-${key}`, { ...range(h), ...q }) as unknown as Result;

function build() {
  const h = buildPipelineHarness();
  const core = h.fixture<{ steps: FixtureStep[] }>("events-core");
  h.play(core.steps);
  h.play([{ day: 21, account: "coastal-hie", step: "invitation_accepted", offer: 1 }]);
  h.stack.watcher.run();
  // Close some opportunities so the pipeline reports have something to say.
  const opps = h.rows<{ id: string; account_id: string }>(
    "SELECT id, account_id FROM opportunity ORDER BY created_at, rowid",
  );
  const [first, second, third] = opps;
  h.stack.pipeline.move(h.operator(), first!.id, { to: "lost", reasonCode: "no_budget" });
  h.stack.pipeline.move(h.operator(), second!.id, { to: "lost", reasonCode: "timing" });
  h.stack.pipeline.move(h.operator(), third!.id, {
    to: "deferred",
    reasonCode: "no_economic_buyer",
  });
  h.stack.ingest.run();
  return h;
}

describe("system reports", () => {
  it("lists the eight system reports, owned by nobody", () => {
    const h = buildPipelineHarness();
    const items = h.stack.reports.list(h.reader()).items;
    expect(items.map((r) => r.reportKey).sort()).toEqual([
      "cost_per_held_session",
      "hypotheses_verdicts",
      "icp_to_scoping",
      "loss_defer_reasons",
      "nba_to_sessions",
      "signals_before_held",
      "targets_vs_actuals",
      "time_in_stage",
    ]);
    expect(items.every((r) => r.system && r.ownerUserId === null && r.question.endsWith("?"))).toBe(
      true,
    );
  });
  it("loss_defer_reasons: the reasons sum to the lost and deferred opportunities, matching a direct count", () => {
    const h = build();
    const r = run(h, "loss_defer_reasons");
    const byReason = (result: string, reason: string) =>
      r.rows.find((x) => x["result"] === result && x["reason"] === reason)?.["opportunities"];
    expect(byReason("lost", "no_budget")).toBe(1);
    expect(byReason("lost", "timing")).toBe(1);
    expect(byReason("deferred", "no_economic_buyer")).toBe(1);
    const direct = h.rows<{ n: number }>(
      "SELECT count(*) n FROM outcome WHERE result IN ('lost','deferred')",
    )[0]!.n;
    expect(r.rows.reduce((a, x) => a + (x["opportunities"] as number), 0)).toBe(direct);
  });
  it("time_in_stage: the median days at a stage match the history", () => {
    const h = build();
    const r = run(h, "time_in_stage");
    expect(r.columns).toEqual(["stage", "median_days"]);
    expect(r.rows.map((x) => x["stage"])).toEqual([
      "target_identified",
      "researched",
      "icp_matched",
      "hypothesis_formed",
      "engaged",
      "offer_requested",
      "session_booked",
      "session_held",
      "problem_validated",
      "qualified",
      "scoping",
      "proposal",
    ]);
    // Northvale was identified on day 0 and researched on day 1: one day at "target_identified" at the median or less.
    const t = r.rows.find((x) => x["stage"] === "target_identified")!["median_days"] as number;
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(2);
  });
  it("icp_to_scoping: the counts equal the funnel steps", () => {
    const h = build();
    const r = run(h, "icp_to_scoping");
    const count = (offer: string, step: string) =>
      r.rows.find((x) => x["offer"] === offer && x["step"] === step)?.["accounts"];
    const held1 = h.rows<{ n: number }>(
      "SELECT count(DISTINCT w.account_id) n FROM workshop_state_history s JOIN workshop w ON w.id = s.workshop_id WHERE w.offer_id = 'offer-1' AND s.to_state = 'held'",
    )[0]!.n;
    expect(count("offer-1", "Held")).toBe(held1);
    expect(count("offer-6", "Held")).toBe(1);
    expect(count("all", "ICP matched")).toBe(
      h.rows<{ n: number }>(
        "SELECT count(DISTINCT account_id) n FROM icp_fit_assessment WHERE status IN ('strong','possible')",
      )[0]!.n,
    );
  });
  it("cost_per_held_session and targets_vs_actuals report the figures beside their targets", () => {
    const h = build();
    expect(run(h, "cost_per_held_session").rows.map((x) => x["measure"])).toEqual([
      "AI and research cost per held session",
      "Engineer hours per held session",
      "Held sessions",
    ]);
    const t = run(h, "targets_vs_actuals");
    expect(t.rows.find((x) => x["kpi"] === "offer1.booked_to_held")).toMatchObject({
      target: 70,
      status: "hypothesis",
    });
    expect(t.rows.find((x) => x["kpi"] === "offer1.requested_to_booked")).toMatchObject({
      target: null,
      status: "to be provided",
    });
  });
  it("hypotheses_verdicts and signals_before_held read the owning modules", () => {
    const h = build();
    const n = h.northvale();
    // The decisions are inserted as the hypotheses module would record them; its evidence trigger is not under test here.
    h.db.raw.exec("DROP TRIGGER hypothesis_validated_needs_evidence");
    h.withoutForeignKeys(() => {
      const at = h.day(10).toISOString();
      for (const [i, status] of ["validated", "rejected"].entries()) {
        h.db.raw
          .prepare(
            "INSERT INTO hypothesis_status_decision (id, hypothesis_id, from_status, to_status, note, decided_by, decided_by_type, decided_at) VALUES (?,?,?,?,?,?,?,?)",
          )
          .run(
            `hd-${i}`,
            n.h,
            "untested",
            status,
            "Reviewed against the evidence.",
            "analyst-1",
            "human",
            at,
          );
      }
    });
    const v = run(h, "hypotheses_verdicts");
    expect(v.rows).toEqual([
      { verdict: "validated", hypotheses: 1 },
      { verdict: "rejected", hypotheses: 1 },
    ]);
    const s = run(h, "signals_before_held");
    expect(s.columns).toEqual(["workshop", "account", "session_date", "approved_signals_before"]);
    expect(s.rows.length).toBe(
      h.rows("SELECT subject_id FROM analytics_fact WHERE kind = 'workshop_held'").length,
    );
  });
  it("nba_to_sessions: accepted invitations, and how many reached a request and a held session", () => {
    const h = build();
    const r = run(h, "nba_to_sessions");
    // Northvale accepted on day 3 and then requested and held a session; coastal-hie accepted on day 21, after its own
    // request and held session, so it has not (yet) reached either step through the invitation.
    expect(r.rows).toEqual([
      { step: "Invitations accepted", accounts: 2 },
      { step: "Session requested", accounts: 1 },
      { step: "Session held", accounts: 1 },
    ]);
  });
});

describe("saved copies and exports", () => {
  it("saves a copy under the caller with its own filters, leaving the original unchanged, and runs it with those filters", () => {
    const h = build();
    const before = h.rows("SELECT * FROM saved_report WHERE owner_user_id IS NULL");
    const copy = h.stack.reports.saveCopy(h.lead(), {
      reportKey: "loss_defer_reasons",
      name: "My loss reasons",
      filters: { ...range(h), icp: "icp_1", offer: "all" },
    });
    expect(copy).toMatchObject({
      reportKey: "loss_defer_reasons",
      name: "My loss reasons",
      system: false,
      filters: { icp: "icp_1" },
    });
    expect(copy.ownerUserId).toBe(h.lead().userId);
    expect(h.rows("SELECT * FROM saved_report WHERE owner_user_id IS NULL")).toEqual(before);
    const result = h.stack.reports.run(h.lead(), copy.id, {}) as unknown as Result;
    expect(result.filters).toMatchObject({ icp: "icp_1", from: range(h).from, to: range(h).to });
    const overridden = h.stack.reports.run(h.lead(), copy.id, { icp: "all" }) as unknown as Result;
    expect(overridden.filters["icp"]).toBe("all");
    expect(h.stack.reports.list(h.lead()).items.filter((r) => !r.system)).toHaveLength(1);
    expect(h.stack.reports.list(h.operator()).items.filter((r) => !r.system)).toHaveLength(0);
  });
  it("hides another person's copy, refuses a bad period, and never changes or deletes a system row", () => {
    const h = build();
    const copy = h.stack.reports.saveCopy(h.lead(), {
      reportKey: "time_in_stage",
      name: "Mine",
      filters: range(h),
    });
    const attempt = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return e as HttpError;
      }
      return undefined;
    };
    expect(attempt(() => h.stack.reports.run(h.operator(), copy.id, {}))?.status).toBe(404);
    expect(attempt(() => h.stack.reports.run(h.lead(), "report-time_in_stage", {}))?.status).toBe(
      422,
    );
    expect(
      attempt(() =>
        h.stack.reports.saveCopy(h.lead(), {
          reportKey: "time_in_stage",
          name: "X",
          filters: { from: "2026-02-01", to: "2026-01-01" },
        }),
      )?.status,
    ).toBe(422);
    expect(
      attempt(() =>
        h.stack.reports.saveCopy(h.operator(), { reportKey: "nope", name: "X", filters: {} }),
      )?.status,
    ).toBe(400);
    expect(
      attempt(() =>
        h.db.raw
          .prepare("UPDATE saved_report SET name = 'x' WHERE id = 'report-time_in_stage'")
          .run(),
      ),
    ).toBeDefined();
    expect(
      attempt(() =>
        h.db.raw.prepare("DELETE FROM saved_report WHERE id = 'report-time_in_stage'").run(),
      ),
    ).toBeDefined();
    expect(
      attempt(() =>
        h.stack.reports.saveCopy(h.lead(), {
          reportKey: "time_in_stage",
          name: "It is AI-ready",
          filters: {},
        }),
      )?.status,
    ).toBe(422);
  });
  it("exports a CSV that matches the screen rows and filters, with no address or claim text", () => {
    const h = build();
    const screen = run(h, "loss_defer_reasons");
    const csv = h.stack.reports.run(h.lead(), "report-loss_defer_reasons", {
      ...range(h),
      format: "csv",
    }) as unknown as { csv: string };
    const lines = csv.csv.trim().split("\r\n");
    expect(lines[0]).toBe(screen.columns.join(","));
    expect(lines.length - 1).toBe(screen.rows.length);
    expect(lines[1]).toBe(screen.columns.map((c) => screen.rows[0]![c] ?? "").join(","));
    expect(csv.csv).not.toMatch(/@|AI-ready|example\.org/);
  });
  it("needs the analytics read right and refuses AI and system actors", () => {
    const h = build();
    let denied: HttpError | undefined;
    try {
      h.stack.reports.run({ ...h.reader(), permissions: [] }, "report-time_in_stage", range(h));
    } catch (e) {
      denied = e as HttpError;
    }
    expect(denied?.status).toBe(403);
    for (const type of ["ai", "system"] as const) {
      let r: HttpError | undefined;
      try {
        h.stack.reports.saveCopy(h.automated(type), {
          reportKey: "time_in_stage",
          name: "X",
          filters: {},
        });
      } catch (e) {
        r = e as HttpError;
      }
      expect(r?.codes).toEqual(["human_required"]);
    }
  });
});
