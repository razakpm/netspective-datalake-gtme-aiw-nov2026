import { describe, expect, it } from "vitest";
import { buildIntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T034 (quickstart V12 to V14): the confidence gate through the real services.
const GATE = ["do_nothing", "research_account", "verify_icp", "enrich_stakeholder"];

describe("the confidence gate", () => {
  it("V12: a low band on an otherwise eligible ICP 1 account allows only research, verify, enrich or do nothing", async () => {
    const h = buildIntentHarness();
    const o = h.org("northvale", [["sender_onboarding_friction", "observed"]]);
    h.contact(o.id, "alex@northvale-hie.example", { consent: "given" });
    const r = await h.evaluated(o.id);
    expect(r.assessment!.confidence).toBe("low");
    expect(GATE).toContain(r.action!.action);
    for (const x of r.action!.removed)
      if (!GATE.includes(x.action)) expect(x.rule).toMatch(/low_confidence|icp_/);
    expect(r.action!.removed.find((x) => x.action === "invite_offer_1")!.rule).toBe(
      "low_confidence",
    );
  });

  it("V13: an unmet SQL rule removes the paid scope", async () => {
    const h = buildIntentHarness();
    const r = await h.evaluated(h.northvale().o.id);
    expect(r.assessment!.confidence).toBe("medium");
    expect(r.action!.removed.find((x) => x.action === "prepare_paid_scope")!.rule).toBe(
      "sql_not_met",
    );
  });

  it("V14: a buyer confirming the pain raises the band, allows more and supersedes with reason confidence", async () => {
    const h = buildIntentHarness();
    const { o } = h.summitcare();
    const before = await h.evaluated(o.id);
    expect(before.assessment!.confidence).toBe("low");
    expect(before.action!.action).toBe("research_account");
    h.buyerConfirm(o.id);
    const after = await h.evaluated(o.id);
    expect(after.assessment!.confidence).toBe("high");
    expect(after.assessment!.buyingStage).toBe("problem_confirmed");
    expect(after.action!.removed.length).toBeLessThan(before.action!.removed.length);
    expect(after.action!.id).not.toBe(before.action!.id);
    expect(h.actions.get(h.operator(), before.action!.id)).toMatchObject({
      state: "superseded",
      supersededReason: "confidence",
    });
  });
});
