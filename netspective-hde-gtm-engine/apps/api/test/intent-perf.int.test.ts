import { describe, expect, it } from "vitest";
import { buildIntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T053 (plan "Performance Goals"): one evaluation without the assistant in under one second;
// the nightly go-live run over 500 synthetic accounts within minutes (the time is printed for the record).
describe("intent performance", () => {
  it("evaluates one account in under one second", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    await h.evaluate(o.id);
    const start = performance.now();
    await h.evaluate(o.id);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("runs the nightly go-live over 500 accounts within minutes", async () => {
    const h = buildIntentHarness();
    const at = h.now().toISOString();
    const insert = h.db.raw.prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    );
    h.db.transaction(() => {
      for (let i = 0; i < 500; i++)
        insert.run(`acc-perf-${i}`, `Synthetic ${i}`, `synthetic ${i}`, at, at);
    });
    const start = performance.now();
    const r = await h.nightly.run();
    const ms = performance.now() - start;
    console.info(`intent nightly go-live: ${r.goLive} accounts in ${Math.round(ms)} ms`);
    expect(r.goLive).toBe(500);
    expect(ms).toBeLessThan(5 * 60_000);
  }, 300_000);
});
