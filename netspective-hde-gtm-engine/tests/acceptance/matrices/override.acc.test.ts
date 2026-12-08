import { afterEach, describe, expect, it } from "vitest";
import { intentSeed } from "../../../apps/api/test-support/intent-http-flow.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";

// FR-019 and FR-018: a model's output cannot override a rule. The fake model is scripted to propose the one
// action each rule forbids; the rule's result stands, the fallback is recorded, and the rule is named
// (constitution IX; feature 011 allowed-action rules over features 002, 005, 006, 008).
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

type Evaluation = {
  action: {
    action: string;
    fallbackReason: string | null;
    removed: { action: string; rule: string }[];
  };
};

describe(owned({ feature: "011", requirement: "FR-009" }, "a model cannot override a rule"), () => {
  it("an excluded organisation, a full offer and an unmet SQL rule each survive a model that proposes the forbidden action", async () => {
    stack = await freshStack({ intentAi: true });
    const { fx } = stack;
    const seed = intentSeed(fx);
    const orgs = {
      helixbio: seed.org("helixbio"),
      riverbend: seed.org("riverbend"),
    };
    const script = (accountId: string, action: string, target: { kind: string; id: string }) =>
      fx.workshopRules.unshift({
        task: "synthesis",
        whenTextIncludes: ['"allowed":', `"accountId":"${accountId}"`],
        respond: {
          entityIds: { accountId, assessmentId: "$FIELD:assessmentId" },
          action,
          target,
          alternatives: [],
          why: { this: "A reason.", now: "Now.", person: "Someone.", wouldChange: "New evidence." },
          evidenceRefs: [{ kind: "account", id: accountId }],
          reviewStatus: "unreviewed",
        },
        repeat: true,
      });
    const evaluate = async (accountId: string) => {
      const r = await stack.as("operator")("POST", `/accounts/${accountId}/intent/evaluations`, {});
      expect(r.status, r.body).toBe(200);
      return r.json<Evaluation>().action;
    };

    // 1. An excluded organisation is never invited.
    script(orgs.helixbio.accountId, "invite_offer_1", {
      kind: "contact",
      id: orgs.helixbio.contactId,
    });
    const helix = await evaluate(orgs.helixbio.accountId);
    expect(helix.action, "an excluded organisation must not be invited").not.toBe("invite_offer_1");
    expect(helix.fallbackReason).toBe("action_not_allowed");
    expect(helix.removed.find((r) => r.action === "invite_offer_1")?.rule).toBe("icp_excluded");

    // 2. A full Offer 6 is never recommended.
    seed.fillOffer6();
    script(orgs.riverbend.accountId, "invite_offer_6", {
      kind: "contact",
      id: orgs.riverbend.contactId,
    });
    const river = await evaluate(orgs.riverbend.accountId);
    expect(river.action, "a full offer must not be recommended").not.toBe("invite_offer_6");
    expect(river.fallbackReason).toBe("action_not_allowed");
    expect(river.removed.find((r) => r.action === "invite_offer_6")?.rule).toBe("offer_full");

    // 3. Paid scoping is never prepared while the SQL rule is not met.
    script(orgs.riverbend.accountId, "prepare_paid_scope", {
      kind: "account",
      id: orgs.riverbend.accountId,
    });
    const summit = await evaluate(orgs.riverbend.accountId);
    expect(summit.action, "scoping must not be prepared while the SQL rule is unmet").not.toBe(
      "prepare_paid_scope",
    );
    expect(summit.fallbackReason).toBe("action_not_allowed");
    expect(summit.removed.find((r) => r.action === "prepare_paid_scope")?.rule).toBe("sql_not_met");

    // That each fallback reason is "action_not_allowed" is the proof the model was consulted and overruled.
    expect(fx.email.requests).toHaveLength(0);
  });
});
