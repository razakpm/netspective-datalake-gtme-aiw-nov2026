import { describe, expect, it } from "vitest";
import { accountFacts } from "../src/modules/accounts/index.js";
import { currentFit } from "../src/modules/icp/index.js";
import { buildContentHarness } from "../test-support/content-harness.js";

// Feature 009 task T019: the harness seeds the synthetic fixtures and its actors work.
describe("content harness", () => {
  it("seeds every organisation with its country and fit, and every actor resolves", () => {
    const h = buildContentHarness();
    for (const o of h.FIXTURES.orgs) h.seedOrg(o.key);
    const facts = h.db.transaction((tx) => accountFacts(tx, "acc-northvale"));
    expect(facts).toMatchObject({ name: "Northvale HIE", country: "US", suppressed: false });
    expect(h.db.transaction((tx) => accountFacts(tx, "acc-harbor"))?.country).toBeNull();
    expect(h.db.transaction((tx) => currentFit(tx, "acc-helixbio")).fit).toBe("excluded");
    expect(h.db.transaction((tx) => currentFit(tx, "acc-northvale")).icp).toBe("icp1");
    expect(h.operator().permissions).toContain("content.edit");
    expect(h.approver().permissions).toContain("campaigns.approve");
    expect(h.approver2().permissions).toContain("content.approve");
    expect(h.reader().permissions).toContain("content.read");
    expect(h.reader().permissions).not.toContain("content.edit");
    expect(h.ai().actorType).toBe("ai");
    expect(h.system().actorType).toBe("system");
    const hyp = h.validatedHypothesis("acc-northvale");
    expect(hyp.signalId).toBeTruthy();
  });
});
