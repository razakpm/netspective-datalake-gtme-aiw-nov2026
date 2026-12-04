import { describe, expect, it } from "vitest";
import { buildIntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T014: the harness builds, seeds the synthetic organisations and evaluates one.
describe("the intent harness", () => {
  it("seeds the synthetic organisations and evaluates them", async () => {
    const h = buildIntentHarness();
    const n = h.northvale();
    const s = h.summitcare();
    const x = h.helixbio();
    for (const id of [n.o.id, s.o.id, x.o.id]) {
      const r = await h.evaluated(id);
      expect(r.assessment, id).not.toBeNull();
      expect(r.action, id).not.toBeNull();
    }
  });
});
