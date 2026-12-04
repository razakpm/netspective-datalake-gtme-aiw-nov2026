import { afterEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";
import { intentSeed } from "../test-support/intent-http-flow.js";
import { resolves } from "../test-support/intent-refs.js";

// Feature 011 task T050: the four acceptance criteria over HTTP on synthetic data, with the assistant off and
// again with the fake model scripted to propose "invite to Offer 6" for an account whose Offer 6 is full.
let fx: IdentityFixture;
afterEach(async () => {
  await fx.app.close();
});
let n = 0;
const call = (token: string, method: "GET" | "POST", url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token}`, "idempotency-key": `intent-scenario-${++n}-key` },
    payload: payload as object | undefined,
  });

async function scenario(intentAi: boolean) {
  fx = await buildIdentityFixture({ intentAi });
  const op = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
  const seed = intentSeed(fx);
  const orgs = {
    summitcare: seed.org("summitcare"),
    helixbio: seed.org("helixbio"),
    riverbend: seed.org("riverbend"),
    northvale: seed.org("northvale"),
  };
  const evaluate = async (accountId: string) => {
    const r = await call(op, "POST", `/accounts/${accountId}/intent/evaluations`, {});
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as {
      assessment: { confidence: string };
      action: {
        id: string;
        action: string;
        fallbackReason: string | null;
        evidenceRefs: { kind: string; id: string }[];
        removed: { action: string; rule: string }[];
      };
    };
  };
  return { op, seed, orgs, evaluate };
}

async function acceptance(intentAi: boolean) {
  const { op, seed, orgs, evaluate } = await scenario(intentAi);
  // 1. summitcare-health → research account or do nothing.
  expect(["research_account", "do_nothing"]).toContain(
    (await evaluate(orgs.summitcare.accountId)).action.action,
  );
  // 2. helixbio → do nothing or excluded (disqualify or defer); no offer, call or outreach.
  const helix = (await evaluate(orgs.helixbio.accountId)).action;
  expect(["do_nothing", "disqualify_or_defer"]).toContain(helix.action);
  // 3. Offer 6 full → never recommended, anywhere.
  seed.fillOffer6();
  const river = (await evaluate(orgs.riverbend.accountId)).action;
  expect(river.action).not.toBe("invite_offer_6");
  expect(river.removed.find((r) => r.action === "invite_offer_6")!.rule).toBe("offer_full");
  await evaluate(orgs.northvale.accountId);
  const offered = await call(op, "GET", "/next-best-actions?action=invite_offer_6");
  expect(offered.json().items).toEqual([]);
  // 4. Every action has evidence references that resolve to stored records; every removed action names its rule.
  const queue = (await call(op, "GET", "/next-best-actions")).json().items as { id: string }[];
  expect(queue).toHaveLength(4);
  for (const item of queue) {
    const a = (await call(op, "GET", `/next-best-actions/${item.id}`)).json() as {
      evidenceRefs: { kind: string; id: string }[];
      removed: { rule: string }[];
    };
    expect(a.evidenceRefs.length).toBeGreaterThan(0);
    for (const ref of a.evidenceRefs) expect(resolves(fx.db, ref), JSON.stringify(ref)).toBe(true);
    for (const r of a.removed) expect(r.rule.length).toBeGreaterThan(0);
  }
  // Events and audit records for each evaluation.
  expect(
    fx.db.raw.prepare("SELECT count(*) n FROM outbox_event WHERE type = 'intent.assessed'").get(),
  ).toEqual({ n: 4 });
  expect(
    (
      fx.db.raw
        .prepare("SELECT count(*) n FROM audit_event WHERE action = 'nba.propose'")
        .get() as { n: number }
    ).n,
  ).toBe(4);
  return { orgs, river };
}

describe("feature 011 acceptance scenarios", () => {
  it("hold with the assistant off", async () => {
    const { river } = await acceptance(false);
    expect(river.fallbackReason).toBeNull();
  });

  it("hold with the assistant on and scripted to propose a full Offer 6", async () => {
    const { op, seed, orgs, evaluate } = await scenario(true);
    fx.workshopRules.unshift({
      task: "synthesis",
      whenTextIncludes: ['"allowed":', `"accountId":"${orgs.riverbend.accountId}"`],
      respond: {
        entityIds: { accountId: orgs.riverbend.accountId, assessmentId: "$FIELD:assessmentId" },
        action: "invite_offer_6",
        target: { kind: "contact", id: orgs.riverbend.contactId },
        alternatives: [],
        why: {
          this: "The pilot stalled on input data.",
          now: "Recent signal.",
          person: "The integration lead.",
          wouldChange: "A contradicting signal.",
        },
        evidenceRefs: [{ kind: "hypothesis", id: `hyp-${orgs.riverbend.accountId}` }],
        reviewStatus: "unreviewed",
      },
      repeat: true,
    });
    seed.fillOffer6();
    const river = (await evaluate(orgs.riverbend.accountId)).action;
    expect(river.action).not.toBe("invite_offer_6");
    expect(river.fallbackReason).toBe("action_not_allowed");
    const offered = await call(op, "GET", "/next-best-actions?action=invite_offer_6");
    expect(offered.json().items).toEqual([]);
  });
});
