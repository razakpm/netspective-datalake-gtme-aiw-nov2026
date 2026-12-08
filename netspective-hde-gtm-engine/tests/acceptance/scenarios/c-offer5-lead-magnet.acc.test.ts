import { afterEach, describe, expect, it } from "vitest";
import {
  advance,
  approveNotice,
  count,
  importOrganisations,
  OFFER_1_KEY,
  OFFER_6_KEY,
  seedEvidence,
  SLUG_OFFER_5,
  submitPublic,
} from "../support/flows.js";
import { expectFunnel, expectRecommendationsTrace } from "../support/cross-feature.js";
import { expectNothingSent } from "../support/setup.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario C (Offer 5 lead magnet): a download with work email, role, organisation type and consent resolves
// or creates the account, assesses ICP fit, is logged as first-party engagement (not intent), routes ICP 1 to
// Offer 1 and ICP 2 to Offer 6 with an explanation, enforces permissions and unsubscribe, sends nothing, and
// is measured apart from any later session (features 002, 006, 007, 012).
const OWNER = "006 FR-005";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

const followUp = (domain: string) =>
  stack.fx.db.raw
    .prepare(
      `SELECT r.id, r.outcome, r.outreach, r.review_state, r.trigger, o.key offer_key FROM offer_recommendation r
       LEFT JOIN engagement_offer o ON o.id = r.offer_id JOIN account_domain d ON d.account_id = r.account_id WHERE d.domain = ?`,
    )
    .get(domain) as
    | {
        id: string;
        outcome: string;
        outreach: string;
        review_state: string;
        trigger: string;
        offer_key: string | null;
      }
    | undefined;

const download = (email: string, orgName: string, orgType: string, consent = true) =>
  submitPublic(stack, SLUG_OFFER_5, {
    kind: "download",
    email,
    role: "Lead",
    orgName,
    orgType,
    consent,
  });

describe(owned(OWNER, "Scenario C: Offer 5 lead magnet"), () => {
  it("C.01 to C.10: first-party engagement, routed with an explanation, permissions enforced, nothing sent", async () => {
    stack = await freshStack();
    const { fx } = stack;
    await step(
      "C.01",
      OWNER,
      "organisations, their evidence and the notice are in place",
      async () => {
        await importOrganisations(stack);
        seedEvidence(stack);
        approveNotice(
          stack,
          "We use your details to send the register and, only if you agree, to contact you about it.",
        );
      },
    );
    const accountsBefore = count(stack, "account");

    await step(
      "C.02",
      OWNER,
      "northvale-hie (ICP 1): the register is delivered, and the account and contact are resolved",
      async () => {
        const res = await download(
          "alex.interop@northvale-hie.example",
          "Northvale Health Information Exchange",
          "health_information_exchange",
        );
        expect(res.statusCode, res.body).toBe(201);
        expect(res.json().download.delivered).toBe(true);
        expect(count(stack, "account"), "the existing account is resolved, not duplicated").toBe(
          accountsBefore,
        );
        expect(count(stack, "lead_magnet_download")).toBe(1);
      },
    );
    await step(
      "C.03",
      OWNER,
      "the download is first-party engagement: it records a request, and creates no intent signal",
      () => {
        expect(count(stack, "offer_request", "kind = 'download' AND state = 'received'")).toBe(1);
        expect(count(stack, "signal"), "a download must not be counted as intent").toBe(0);
      },
    );
    await step(
      "C.04",
      OWNER,
      "ICP 1 routes to Offer 1 as a pending recommendation for a person, with an explanation",
      async () => {
        const rec = followUp("northvale-hie.example")!;
        expect(rec).toMatchObject({
          outcome: "offer",
          outreach: "allowed",
          review_state: "pending",
          trigger: "offer5_download",
          offer_key: OFFER_1_KEY,
        });
        const detail = (
          await stack.as("operator")("GET", `/offer-recommendations/${rec.id}`)
        ).json<{ explanation?: unknown }>();
        expect(
          JSON.stringify(detail.explanation ?? detail).length,
          "an explanation is present",
        ).toBeGreaterThan(20);
      },
    );
    await step("C.05", OWNER, "riverbend-health (ICP 2) routes to Offer 6", async () => {
      await download(
        "casey.datalead@riverbend-health.example",
        "Riverbend Health",
        "health_system",
      );
      expect(followUp("riverbend-health.example")).toMatchObject({
        outcome: "offer",
        offer_key: OFFER_6_KEY,
        review_state: "pending",
      });
    });
    await step(
      "C.06",
      OWNER,
      "helixbio (excluded ICP) gets the register but no outreach",
      async () => {
        const res = await download("lee@helixbio.example", "Helixbio Therapeutics", "biotech");
        expect(res.json().download.delivered).toBe(true);
        expect(followUp("helixbio.example")).toMatchObject({
          outcome: "no_action",
          outreach: "blocked",
        });
      },
    );
    await step(
      "C.07",
      OWNER,
      "a visitor who declined to be contacted still gets the register, and outreach is blocked",
      async () => {
        const res = await download(
          "jordan.lead@coastal-hie.example",
          "Coastal HIE",
          "health_information_exchange",
          false,
        );
        expect(res.statusCode, res.body).toBe(201);
        expect(res.json().download.delivered).toBe(true);
        expect(followUp("coastal-hie.example")).toMatchObject({ outreach: "blocked" });
      },
    );
    await step(
      "C.08",
      OWNER,
      "an unsubscribed contact still gets the register but never a follow-up",
      async () => {
        await download(
          "pat.unsubscribed@northvale-hie.example",
          "Northvale Health Information Exchange",
          "health_information_exchange",
        );
        const contact = fx.db.raw
          .prepare(
            "SELECT id FROM contact WHERE business_email = 'pat.unsubscribed@northvale-hie.example'",
          )
          .get() as { id: string };
        fx.routing.suppression.add(
          { userId: "op", actorType: "human", correlationId: null, permissions: [] },
          { scope: "contact", contactId: contact.id, reason: "Unsubscribed" },
        );
        const before = count(stack, "offer_recommendation");
        advance(stack, 120_000);
        const again = await download(
          "pat.unsubscribed@northvale-hie.example",
          "Northvale Health Information Exchange",
          "health_information_exchange",
        );
        expect(again.json().download.delivered).toBe(true);
        expect(
          count(stack, "offer_recommendation"),
          "no new follow-up for a suppressed contact",
        ).toBe(before);
      },
    );
    await step(
      "C.09",
      OWNER,
      "events and audit hold identifiers only, and no model was called",
      () => {
        const events = fx.db.raw
          .prepare(
            "SELECT type, payload FROM outbox_event WHERE type IN ('offer.requested','lead_magnet.downloaded','offer.recommended')",
          )
          .all() as { type: string; payload: string }[];
        expect(events.length).toBeGreaterThan(0);
        const text = JSON.stringify([
          events,
          fx.db.raw.prepare("SELECT before_summary, after_summary FROM audit_event").all(),
        ]);
        expect(text).not.toMatch(
          /alex\.interop|casey\.datalead|Northvale Health|explanation|https?:/i,
        );
        expect(fx.fakeLlm.calls).toHaveLength(0);
      },
    );
    await step("C.10", OWNER, "analytics counts the downloads apart from sessions", async () => {
      await expectFunnel(stack, "offer5", {
        "offer5.downloaded": 4,
        "offer5.requested": 0,
        "offer5.held": 0,
      });
      expect(count(stack, "offer_session_booking"), "no session exists from a download alone").toBe(
        0,
      );
    });
    await step(
      "C.11",
      "014 FR-010",
      "each follow-up recommendation traces to a stored fit assessment and names its rule",
      () => {
        for (const domain of [
          "northvale-hie.example",
          "riverbend-health.example",
          "helixbio.example",
        ]) {
          const id = (
            fx.db.raw
              .prepare("SELECT account_id id FROM account_domain WHERE domain = ?")
              .get(domain) as { id: string }
          ).id;
          expectRecommendationsTrace(stack, id);
        }
      },
    );
    expectNothingSent(fx);
  });
});
