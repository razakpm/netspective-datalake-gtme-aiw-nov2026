import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { approvedCampaign, campaignWithRecipients } from "../test-support/campaign-flow.js";

// Feature 009 US6 (task T050; quickstart V23 to V28): nothing is queued without an approval record over
// the exact message versions, by someone other than the author.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { status: e.status, codes: e.codes ?? [] };
  }
  throw new Error("expected a refusal");
}

describe("approval", () => {
  it("V23: renders and checks one message per included recipient", async () => {
    const { h, c } = await campaignWithRecipients();
    const messages = h.messages.list(h.reader(), c.id);
    expect(messages).toHaveLength(2);
    for (const m of messages) {
      expect(m).toMatchObject({ state: "draft", messageVersion: 1, findings: [], covered: false });
      expect(m.headerNames).toEqual(["List-Unsubscribe", "List-Unsubscribe-Post"]);
      expect(m.text).toContain("1 Example Street, Example City, EX 00000");
      expect(m.html).toContain("/public/unsubscribe/");
      expect(m.approvalReasons).toContain("first_time_campaign");
    }
  });

  it("V24: submit is refused with a blocked message or an unverified sender", async () => {
    const unverified = await campaignWithRecipients({}, false);
    expect(
      (await problem(() => unverified.h.campaigns.submit(unverified.h.operator(), unverified.c.id)))
        .codes,
    ).toEqual(["sender_not_verified"]);
    const { h, c } = await campaignWithRecipients();
    const m = h.messages.list(h.reader(), c.id)[0]!;
    const edited = h.messages.editPersonalisation(h.operator(), m.id, {
      personal: [
        {
          id: "a1",
          kind: "framing",
          text: "We noticed you visited our pricing page.",
          inputs: [{ kind: "role", ref: "cio" }],
        },
      ],
    });
    expect(edited).toMatchObject({ state: "blocked", messageVersion: 2 });
    expect(edited.findings.map((f) => f.code)).toEqual(["tracked_behaviour"]);
    expect((await problem(() => h.campaigns.submit(h.operator(), c.id))).codes).toEqual([
      "message_blocked",
    ]);
  });

  it("V25: the decision needs campaigns.approve and refuses the author; a rejection needs a reason", async () => {
    const { h, c } = await campaignWithRecipients();
    const submitted = h.campaigns.submit(h.operator(), c.id);
    expect(submitted.state).toBe("awaiting_approval");
    expect(
      (await problem(() => h.campaigns.decide(h.operator(), c.id, { decision: "approve" }))).status,
    ).toBe(403);
    for (const who of [h.ai(), h.system()]) {
      expect(
        (await problem(() => h.campaigns.decide(who, c.id, { decision: "approve" }))).status,
      ).toBe(403);
    }
    // The content version's reviewer approved the content; the content author (operator) wrote the campaign.
    expect(
      (await problem(() => h.campaigns.decide(h.approver2(), c.id, { decision: "reject" }))).codes,
    ).toEqual(["reason_required"]);
    const rejected = h.campaigns.decide(h.approver2(), c.id, {
      decision: "reject",
      reason: "A line reads as tracking",
    });
    expect(rejected.state).toBe("draft");
    expect(h.messages.list(h.reader(), c.id).map((m) => m.state)).toEqual(["draft", "draft"]);
  });

  it("V26: approving writes the record and links each message with its hash; campaign.approved once", async () => {
    const { h, c } = await approvedCampaign();
    const view = h.campaigns.get(h.reader(), c.id);
    expect(view.state).toBe("approved");
    expect(view.approval).toMatchObject({
      decision: "approve",
      approverId: "approver-2",
      authorId: "operator-1",
      reasons: ["first_time_campaign", "high_value_personalised"],
      ruleVersion: "approval-rules-1",
      contentVersionNo: 1,
    });
    expect(view.approval!.claims).toHaveLength(1);
    expect(view.approval!.messageIds).toHaveLength(2);
    const links = h.db.raw
      .prepare(
        "SELECT l.text_hash, m.text_hash h FROM message_approval_message l JOIN message m ON m.id = l.message_id",
      )
      .all() as { text_hash: string; h: string }[];
    expect(links.every((l) => l.text_hash === l.h)).toBe(true);
    expect(
      h.messages.list(h.reader(), c.id).every((m) => m.covered && m.state === "approved"),
    ).toBe(true);
    expect(h.outboxOf("campaign.approved")).toEqual([
      { campaign_id: c.id, approval_id: view.approval!.id },
    ]);
  });

  it("V27: queueing without approval is refused and the provider is never called", async () => {
    const { h, c } = await campaignWithRecipients();
    expect((await problem(() => h.send.queue(h.lead(), c.id))).codes).toEqual([
      "approval_required",
    ]);
    h.campaigns.submit(h.operator(), c.id);
    expect((await problem(() => h.send.queue(h.lead(), c.id))).codes).toEqual([
      "approval_required",
    ]);
    await h.runSends();
    expect(h.email.requests).toHaveLength(0);
  });

  it("V28: an edit after approval is a new, uncovered version; AI and system actors cannot queue", async () => {
    const { h, c } = await approvedCampaign();
    const m = h.messages.list(h.reader(), c.id)[0]!;
    const edited = h.messages.editPersonalisation(h.operator(), m.id, {
      personal: [
        {
          id: "p1",
          kind: "framing",
          text: "Integration leads often own this review.",
          inputs: [{ kind: "role", ref: "integration_lead" }],
        },
      ],
    });
    expect(edited).toMatchObject({ messageVersion: 2, state: "draft", covered: false });
    expect(h.messages.get(h.reader(), m.id).state).toBe("superseded");
    expect(h.campaigns.get(h.reader(), c.id).notices).toContain("approval_voided");
    expect((await problem(() => h.send.queue(h.lead(), c.id))).codes).toEqual([
      "approval_required",
    ]);
    for (const who of [h.ai(), h.system()]) {
      expect((await problem(() => h.send.queue(who, c.id))).status).toBe(403);
    }
    // A new sender identity version voids the cover too.
    const again = await approvedCampaign();
    await again.h.identity();
    expect(again.h.messages.list(again.h.reader(), again.c.id).every((x) => !x.covered)).toBe(true);
  });
});
