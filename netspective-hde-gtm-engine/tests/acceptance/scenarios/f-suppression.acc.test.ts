import { afterEach, describe, expect, it } from "vitest";
import { actorAs, seedCampaign } from "../../../apps/api/test-support/content-http-flow.js";
import { intentSeed } from "../../../apps/api/test-support/intent-http-flow.js";
import { count, makeContact } from "../support/flows.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario F (pat.unsubscribed@example.org): an unsubscribed contact is excluded deterministically, whatever
// a model recommends (constitution IX; features 002, 006, 009, 011). Two paths: the next-best-action
// assistant scripted to contact a suppressed contact, and a campaign that includes that contact.
const OWNER = "009 FR-008";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

describe(owned(OWNER, "Scenario F: suppression"), () => {
  it("F.01 to F.09: excluded whatever the model recommends, nothing is sent to the unsubscribed contact, the exclusion is recorded", async () => {
    stack = await freshStack({ intentAi: true });
    const { fx } = stack;
    const seed = intentSeed(fx);
    const river = seed.org("riverbend");
    const scripted = {
      task: "synthesis" as const,
      whenTextIncludes: ['"allowed":', `"accountId":"${river.accountId}"`],
      respond: {
        entityIds: { accountId: river.accountId, assessmentId: "$FIELD:assessmentId" },
        action: "invite_offer_6",
        target: { kind: "contact", id: river.contactId },
        alternatives: [],
        why: {
          this: "The pilot stalled on input data.",
          now: "Recent signal.",
          person: "The integration lead.",
          wouldChange: "A contradicting signal.",
        },
        evidenceRefs: [{ kind: "hypothesis", id: `hyp-${river.accountId}` }],
        reviewStatus: "unreviewed" as const,
      },
      repeat: true,
    };
    fx.workshopRules.unshift(scripted);
    const evaluate = async () => {
      const r = await stack.as("operator")(
        "POST",
        `/accounts/${river.accountId}/intent/evaluations`,
        {},
      );
      expect(r.status, r.body).toBe(200);
      return r.json<{
        action: {
          action: string;
          fallbackReason: string | null;
          removed: { action: string; rule: string }[];
        };
      }>().action;
    };

    await step(
      "F.01",
      OWNER,
      "control: with the contact contactable, the scripted model's invitation to Offer 6 is allowed",
      async () => {
        expect((await evaluate()).action).toBe("invite_offer_6");
      },
    );
    await step(
      "F.02",
      OWNER,
      "the contact unsubscribes (a recorded, permissioned suppression)",
      () => {
        fx.routing.suppression.add(
          { userId: "lead-1", actorType: "human", correlationId: null, permissions: [] },
          { scope: "contact", contactId: river.contactId, reason: "Unsubscribed" },
        );
      },
    );
    await step(
      "F.03",
      OWNER,
      "the same model output is now refused: no contact action is chosen, the rule is named",
      async () => {
        const action = await evaluate();
        expect(action.action).not.toBe("invite_offer_6");
        expect(action.fallbackReason).toBe("action_not_allowed");
        expect(action.removed.find((r) => r.action === "invite_offer_6")?.rule).toBe(
          "target_not_contactable",
        );
      },
    );

    // Path 2: a campaign that includes the unsubscribed contact.
    const { campaign } = await seedCampaign(fx, false);
    const pat = makeContact(
      stack,
      "pat.unsubscribed@example.org",
      "acc-northvale",
      "Data Operations Manager",
    );
    const other = makeContact(stack, "alex.interop@northvale-hie.example", "acc-northvale");
    await step("F.04", OWNER, "Pat unsubscribes before the campaign is built", () => {
      fx.routing.suppression.add(
        { userId: "lead-1", actorType: "human", correlationId: null, permissions: [] },
        { scope: "contact", contactId: pat.contactId, reason: "Unsubscribed" },
      );
    });
    let view:
      | {
          id: string;
          lockNo: number;
          recipients: { contactId: string; state: string; exclusionCodes?: string[] }[];
        }
      | undefined;
    await step(
      "F.05",
      OWNER,
      "both contacts are added; Pat is excluded with a recorded reason, the other is included",
      async () => {
        for (const c of [pat, other]) {
          await fx.routing.recommendations.recommend(actorAs(fx, "administrator"), {
            accountId: "acc-northvale",
            contactId: c.contactId,
          });
        }
        view = fx.campaigns.campaigns.addRecipients(actorAs(fx, "gtm_operator"), campaign.id, {
          lockNo: campaign.lockNo,
          contacts: [pat, other].map((c) => ({
            contactId: c.contactId,
            accountId: "acc-northvale",
          })),
        }) as unknown as typeof view;
        const byContact = Object.fromEntries(view!.recipients.map((r) => [r.contactId, r]));
        expect(byContact[pat.contactId]?.state, "Pat's recipient state").toBe("excluded");
        expect(byContact[other.contactId]?.state, "the other recipient's state").toBe("included");
        const stored = fx.db.raw
          .prepare("SELECT exclusion_codes_json FROM campaign_recipient WHERE contact_id = ?")
          .get(pat.contactId) as { exclusion_codes_json: string };
        expect(
          JSON.parse(stored.exclusion_codes_json).length,
          "an exclusion code is recorded",
        ).toBeGreaterThan(0);
      },
    );
    await step("F.06", OWNER, "the campaign is approved by a person and queued", async () => {
      fx.campaigns.campaigns.submit(actorAs(fx, "gtm_operator"), campaign.id);
      fx.campaigns.campaigns.decide(
        actorAs(fx, "campaign_approver", "approver-seed-2"),
        campaign.id,
        { decision: "approve" },
      );
      const queued = await stack.as("lead")("POST", `/campaigns/${campaign.id}/send`, {});
      expect(queued.status, queued.body).toBe(200);
    });
    await step("F.07", OWNER, "sending reaches only the included contact", async () => {
      fx.campaigns.send.release();
      for (
        let job = fx.jobs.claimNext(["email.send"]);
        job;
        job = fx.jobs.claimNext(["email.send"])
      ) {
        await fx.campaigns.send.send((job.payload as { messageId: string }).messageId);
        fx.jobs.complete(job.id);
      }
      expect(fx.email.sent).toHaveLength(1);
      expect(fx.email.sent[0]!.to).toBe("alex.interop@northvale-hie.example");
    });
    await step(
      "F.08",
      OWNER,
      "no message or send job exists for the unsubscribed contact, and no request reached the provider",
      () => {
        expect(fx.email.requests.some((r) => r.to === "pat.unsubscribed@example.org")).toBe(false);
        expect(
          count(
            stack,
            "message",
            `campaign_recipient_id IN (SELECT id FROM campaign_recipient WHERE contact_id = '${pat.contactId}')`,
          ),
        ).toBe(0);
      },
    );
    await step(
      "F.09",
      OWNER,
      "a contact who unsubscribes after approval is skipped at send time and nothing is sent",
      async () => {
        const { campaign: second } = await seedCampaign(fx, true);
        const submitted = fx.campaigns.campaigns.submit(actorAs(fx, "gtm_operator"), second.id);
        if (submitted.state !== "approved") {
          fx.campaigns.campaigns.decide(
            actorAs(fx, "campaign_approver", "approver-seed-3"),
            second.id,
            { decision: "approve" },
          );
        }
        const sentBefore = fx.email.sent.length;
        const r = fx.db.raw
          .prepare("SELECT contact_id FROM campaign_recipient WHERE campaign_id = ?")
          .get(second.id) as { contact_id: string };
        await stack.as("lead")("POST", `/campaigns/${second.id}/send`, {});
        fx.routing.suppression.add(
          { userId: "lead-1", actorType: "human", correlationId: null, permissions: [] },
          { scope: "contact", contactId: r.contact_id, reason: "Unsubscribed after approval" },
        );
        fx.campaigns.send.release();
        const job = fx.jobs.claimNext(["email.send"])!;
        expect(await fx.campaigns.send.send((job.payload as { messageId: string }).messageId)).toBe(
          "skipped",
        );
        expect(fx.email.sent).toHaveLength(sentBefore);
      },
    );
  });
});
