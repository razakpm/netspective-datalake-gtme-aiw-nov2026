import { describe, expect, it } from "vitest";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T023: the harness opens a qualification for a held workshop with finalised findings and
// has an actor for each role.
describe("qualification harness", () => {
  it("opens a qualification with eleven unknown facts for a held workshop of each offer", async () => {
    const h = buildQualificationHarness();
    for (const offer of [1, 6] as const) {
      const q = await h.open(offer);
      const detail = h.detail(q.id);
      expect(detail.offerId).toBe(`offer-${offer}`);
      expect(detail.facts).toHaveLength(10);
      expect(
        [...detail.facts, detail.fundingPath.budgetOwner].every((f) => f.status === "unknown"),
      ).toBe(true);
      expect(detail.evaluation.sqlMet).toBe(false);
    }
  });
  it("gives each role its own permissions", () => {
    const h = buildQualificationHarness();
    expect(h.lead().permissions).toContain("qualification.confirm");
    expect(h.operator().permissions).not.toContain("qualification.edit");
    expect(h.operator().permissions).toContain("qualification.read");
    expect(h.admin().permissions).toContain("qualification.rules.approve");
    expect(h.admin2().userId).not.toBe(h.admin().userId);
  });
});
