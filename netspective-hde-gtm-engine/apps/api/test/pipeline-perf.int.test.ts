import { describe, expect, it } from "vitest";
import { loadSteps } from "../test-support/pipeline-load.js";
import { buildPipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T060 (SC-009): over one year of synthetic facts for 500 accounts, every KPI and report read completes in
// under five seconds, and the watcher and the ingestion each catch up from the start of the outbox in minutes. The times are
// printed so they can be recorded in the progress notes.
const READ_BUDGET_MS = 5_000;
const CATCH_UP_BUDGET_MS = 180_000;

const time = <T>(fn: () => T): { value: T; ms: number } => {
  const t = performance.now();
  const value = fn();
  return { value, ms: Math.round(performance.now() - t) };
};

describe("analytics over one year for 500 accounts", () => {
  it("reads every KPI and report in under five seconds, and the watcher and ingestion catch up in minutes", () => {
    const h = buildPipelineHarness();
    const steps = loadSteps({ accounts: 500, days: 365, seed: 20261204 });
    const seeded = time(() => h.play(steps));
    expect(steps.length).toBeGreaterThan(3000);
    expect(h.count("account")).toBeGreaterThanOrEqual(500);

    const watcher = time(() => h.stack.watcher.run());
    const ingest = time(() => h.stack.ingest.run());
    expect(watcher.ms).toBeLessThan(CATCH_UP_BUDGET_MS);
    expect(ingest.ms).toBeLessThan(CATCH_UP_BUDGET_MS);
    expect(h.count("opportunity")).toBeGreaterThan(400);
    expect(h.count("analytics_fact")).toBeGreaterThan(3000);

    const range = {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(365).toISOString().slice(0, 10),
    };
    const reads: Record<string, number> = {};
    const check = (name: string, fn: () => unknown) => {
      const r = time(fn);
      reads[name] = r.ms;
      expect(r.ms, name).toBeLessThan(READ_BUDGET_MS);
    };
    for (const icp of ["all", "icp_1", "icp_2"] as const) {
      for (const offer of ["all", "offer_1", "offer_6"] as const) {
        check(`funnels ${icp} ${offer}`, () =>
          h.stack.kpis.funnels(h.lead(), { ...range, icp, offer }),
        );
        check(`kpis ${icp} ${offer}`, () => h.stack.kpis.kpis(h.lead(), { ...range, icp, offer }));
      }
    }
    check("pipeline", () => h.stack.kpis.qualification(h.lead(), range));
    check("csv", () => h.stack.kpis.kpis(h.lead(), { ...range, format: "csv" }));
    for (const r of h.stack.reports.list(h.lead()).items) {
      check(`report ${r.reportKey}`, () => h.stack.reports.run(h.lead(), r.id, range));
    }
    const slowest = Object.entries(reads).sort((a, b) => b[1] - a[1])[0]!;
    console.info(
      `[pipeline-perf] steps=${steps.length} seed=${seeded.ms}ms watcher=${watcher.ms}ms ingest=${ingest.ms}ms ` +
        `facts=${h.count("analytics_fact")} opportunities=${h.count("opportunity")} slowest-read=${slowest[0]} ${slowest[1]}ms`,
    );
  }, 600_000);
});
