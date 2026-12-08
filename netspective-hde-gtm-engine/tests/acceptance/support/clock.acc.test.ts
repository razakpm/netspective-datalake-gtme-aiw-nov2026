import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { advance } from "./flows.js";
import { ACCEPTANCE_ROOT, owned } from "./owner.js";
import { FIXTURE_NOW, freshStack } from "./stack.js";

// Time discipline (feature 014 FR-019): time-dependent behaviour reads the fixture clock, never the real
// one. The fixture clock starts at a fixed instant and moves only when a step advances it; the scenario and
// flow sources are scanned so none reads the real date or waits on real time.
const owner = { feature: "014", requirement: "FR-019" };
describe(owned(owner, "fixture clock decides time-dependent results"), () => {
  it("starts at the fixed instant, far from the real date", async () => {
    const stack = await freshStack();
    try {
      expect(stack.fx.clock.now.toISOString()).toBe(FIXTURE_NOW.toISOString());
      expect(stack.fx.clock.now.getTime()).not.toBe(Date.now());
    } finally {
      await stack.close();
    }
  });

  it("advances only through the helper, by the stated amount", async () => {
    const stack = await freshStack();
    try {
      advance(stack, 4 * 24 * 3600 * 1000);
      expect(stack.fx.clock.now.toISOString()).toBe(
        new Date(FIXTURE_NOW.getTime() + 4 * 24 * 3600 * 1000).toISOString(),
      );
    } finally {
      await stack.close();
    }
  });

  it("is not bypassed: no scenario or flow reads the real date or waits on real time", () => {
    const files = [
      ...readdirSync(join(ACCEPTANCE_ROOT, "scenarios"))
        .filter((f) => f.endsWith(".ts"))
        .map((f) => join(ACCEPTANCE_ROOT, "scenarios", f)),
      join(ACCEPTANCE_ROOT, "support", "flows.ts"),
      join(ACCEPTANCE_ROOT, "support", "cross-feature.ts"),
    ];
    const bypass = /Date\.now\(\)|new Date\(\)|setTimeout\(|performance\.now\(\)/;
    const offenders = files.filter((f) => bypass.test(readFileSync(f, "utf8")));
    expect(offenders, "files that read the real clock").toEqual([]);
  });

  it("does not move on its own", async () => {
    const stack = await freshStack();
    try {
      const before = stack.fx.clock.now.getTime();
      await new Promise((r) => setTimeout(r, 15));
      expect(stack.fx.clock.now.getTime()).toBe(before);
    } finally {
      await stack.close();
    }
  });
});
