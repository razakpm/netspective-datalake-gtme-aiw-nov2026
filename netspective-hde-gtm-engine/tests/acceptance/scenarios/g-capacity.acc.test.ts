import { afterEach, describe, expect, it } from "vitest";
import { actorAs } from "../../../apps/api/test-support/content-http-flow.js";
import {
  approveNotice,
  importOrganisations,
  seedEvidence,
  OFFER_6_KEY,
  advance,
  ok,
} from "../support/flows.js";
import { expectNothingSent } from "../support/setup.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario G (riverbend-health): Offer 6 reaches its monthly limit. It is not recommended, an alternative is
// offered with an explanation, raising the limit changes the outcome only after the recorded change, and a
// new month frees the capacity (constitution XIII; features 005 and 006).
const OWNER = "006 FR-007";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

describe(owned(OWNER, "Scenario G: capacity"), () => {
  it("G.01 to G.08: a full Offer 6 is never recommended; an alternative is offered; a recorded change or a new month restores it", async () => {
    stack = await freshStack();
    const { fx } = stack;
    const lead = actorAs(fx, "sales_service_lead", "lead-1");
    const op = actorAs(fx, "gtm_operator", "operator-1");
    let account = "";
    await step(
      "G.01",
      OWNER,
      "riverbend-health is imported with an accepted pilot-input hypothesis and an ICP 2 fit",
      async () => {
        await importOrganisations(stack);
        seedEvidence(stack);
        approveNotice(stack);
        account = (
          fx.db.raw
            .prepare(
              "SELECT account_id id FROM account_domain WHERE domain = 'riverbend-health.example'",
            )
            .get() as { id: string }
        ).id;
        const at = fx.clock.now.toISOString();
        fx.db.raw
          .prepare(
            "INSERT INTO account_hypothesis (id, account_id, origin, acceptance, statement, category, status, confidence_band, confidence_explanation, created_by, created_at, updated_at, accepted_by, accepted_at) VALUES ('h-river', ?, 'analyst','accepted','The pilot stalled on input provenance.','pilot_input_quality','strengthening','medium','Buyer confirmed it.','analyst-1',?,?,'analyst-1',?)",
          )
          .run(account, at, at, at);
        fx.db.transaction((tx) =>
          fx.routing.icp.assess(tx, account, {
            actorId: "op",
            actorType: "human",
            correlationId: null,
          }),
        );
      },
    );
    await step(
      "G.02",
      OWNER,
      "with room in Offer 6 the recommendation is Offer 6 (the control)",
      async () => {
        const res = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        );
        expect(res.json<{ outcome: string; offerKey: string | null }>()).toMatchObject({
          outcome: "offer",
          offerKey: OFFER_6_KEY,
        });
        fx.routing.recommendations.dismiss(op, res.json<{ id: string }>().id, {
          reason: "Control run",
        });
      },
    );
    const bookings = [1, 2, 3].map((i) =>
      fx.catalogue.bookings.record(lead, "offer-6", {
        sessionDate: fx.clock.now.toISOString().slice(0, 10),
        externalRef: `g-${i}`,
      }),
    );
    let full: {
      id: string;
      outcome: string;
      offerKey: string | null;
      excluded: { offerKey: string; code: string }[];
      alternatives: { kind: string }[];
    };
    await step(
      "G.03",
      OWNER,
      "with Offer 6 at its limit the recommendation is not Offer 6 and names why",
      async () => {
        full = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json();
        expect(full.offerKey).not.toBe(OFFER_6_KEY);
        expect(full.excluded).toContainEqual({ offerKey: OFFER_6_KEY, code: "capacity_exhausted" });
      },
    );
    await step(
      "G.04",
      OWNER,
      "an alternative is offered: wait-list, another offer, research or do nothing",
      () => {
        expect(full.alternatives.map((a) => a.kind)).toEqual([
          "wait_list",
          "offer",
          "research",
          "do_nothing",
        ]);
      },
    );
    await step("G.05", OWNER, "the account can be put on the wait-list by a person", () => {
      fx.routing.waitlist.add(op, "offer-6", {
        accountId: account,
        reason: "Offer 6 is full this month",
      });
      expect(fx.routing.waitlist.list(op, "offer-6")).toHaveLength(1);
    });
    await step(
      "G.06",
      OWNER,
      "raising the limit through the permissioned route changes the outcome only after the recorded change",
      async () => {
        fx.routing.recommendations.dismiss(op, full.id, { reason: "Re-evaluate after the change" });
        const stillFull = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null; id: string }>();
        expect(stillFull.offerKey, "nothing changed yet").not.toBe(OFFER_6_KEY);
        fx.routing.recommendations.dismiss(op, stillFull.id, { reason: "Limit about to change" });
        advance(stack, 60_000);
        const raised = await stack.as("lead")("PUT", "/offers/offer-6/capacity", {
          periodKind: "month",
          limitSessions: 5,
        });
        expect(raised.status, raised.body).toBeLessThan(300);
        const after = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null; id: string }>();
        expect(after.offerKey).toBe(OFFER_6_KEY);
        fx.routing.recommendations.dismiss(op, after.id, { reason: "Next check" });
        const history = (await stack.as("lead")("GET", "/offers/offer-6/capacity")).json<{
          history: { limitSessions: number }[];
        }>().history;
        expect(history.map((h) => h.limitSessions)).toContain(5);
      },
    );
    await step(
      "G.07",
      OWNER,
      "a lowered limit makes Offer 6 not recommended again (the recorded change decides)",
      async () => {
        // The fixture clock is frozen: two changes at the same instant tie, so time moves on between them.
        advance(stack, 60_000);
        ok(
          await stack.as("lead")("PUT", "/offers/offer-6/capacity", {
            periodKind: "month",
            limitSessions: 3,
          }),
        );
        const r = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null; id: string }>();
        expect(r.offerKey).not.toBe(OFFER_6_KEY);
        fx.routing.recommendations.dismiss(op, r.id, { reason: "Next check" });
      },
    );
    await step(
      "G.08",
      OWNER,
      "a cancelled booking, or the next month on the clock, frees the capacity",
      async () => {
        fx.catalogue.bookings.cancel(lead, bookings[0]!.id);
        const freed = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null; id: string }>();
        expect(freed.offerKey).toBe(OFFER_6_KEY);
        fx.routing.recommendations.dismiss(op, freed.id, { reason: "Next check" });
        // Re-fill, then move the clock to the first day of the next month.
        fx.catalogue.bookings.record(lead, "offer-6", {
          sessionDate: fx.clock.now.toISOString().slice(0, 10),
          externalRef: "g-refill",
        });
        const blocked = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null; id: string }>();
        expect(blocked.offerKey).not.toBe(OFFER_6_KEY);
        fx.routing.recommendations.dismiss(op, blocked.id, { reason: "Next check" });
        advance(stack, 31 * 86_400_000);
        const nextMonth = ok(
          await stack.as("operator")("POST", `/accounts/${account}/offer-recommendations`, {}),
          201,
        ).json<{ offerKey: string | null }>();
        expect(nextMonth.offerKey).toBe(OFFER_6_KEY);
      },
    );
    expectNothingSent(fx);
  });
});
